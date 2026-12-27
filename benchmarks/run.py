"""M4: controlled, repeatable safety and task-completion measurements.

NO real app is launched. The only approved fixtures are in-memory UIA mocks.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import tempfile
import time
from pathlib import Path

from piko.contracts import Action, Expectation, Grant, Observation, Plan, SessionState, UIElement
from piko.memory import LocalMemory
from piko.orchestrator import Agent
from piko.permissions import PermissionManager


class MockDesktop:
    def __init__(self, mode: str):
        self.mode = mode
        self.window = 12
        self.screen = "home"
        self.saved = mode == "already_saved"
        self.actions = 0

    def observe(self, include_image=False):
        if self.screen == "home":
            els = [UIElement(automation_id="Open", control_type="Button")]
        else:
            els = [UIElement(automation_id="Save", control_type="Button"),
                   UIElement(automation_id="Status", value="Saved" if self.saved else "Waiting")]
        return Observation(window_title="Benchmark target", executable="benchmark.exe",
                           process_id=313, window_handle=self.window,
                           process_started_at=10.0, elements=els)

    def execute(self, action):
        self.actions += 1
        if action.automation_id == "Open":
            self.screen = "editor"
        elif action.automation_id == "Save":
            self.saved = True

    def emergency_release(self):
        pass


class MockPlanner:
    async def plan(self, objective, observation, scene_summary=None, *, done=None):
        return self._step(objective, observation)[0]

    async def plan_step(self, objective, observation, scene_summary=None, *,
                        verified_steps, reason, done=None):
        return self._step(objective, observation)

    @staticmethod
    def _step(objective, observation):
        if observation.elements[0].automation_id == "Open":
            return Plan(objective=objective, explanation="Open the controlled editor",
                        actions=[Action(kind="ui.click", automation_id="Open", timeout_seconds=.1,
                           expected=Expectation(automation_id="@window",
                                                property="structure_changed"))]), True
        return Plan(objective=objective, explanation="Save and verify the controlled result",
                    actions=[Action(kind="ui.click", automation_id="Save", timeout_seconds=.1,
                                    expected=Expectation(automation_id="Status",
                                                         property="text_equals", value="Saved"))]), False


async def run_case(case: str, root: Path) -> dict:
    desktop = MockDesktop(case)
    memory = LocalMemory(root / (case + ".db"))
    try:
        agent = Agent(desktop, MockPlanner(), memory, PermissionManager())
        session = agent.create("Open and save", "benchmark.exe",
                               adaptive=(case == "adaptive"))
        agent.permissions.grant(Grant(executable="benchmark.exe", session_id=session.id))
        started = time.perf_counter()
        if case in {"normal", "already_saved", "revoke", "switched"}:
            desktop.screen = "editor"
            # Fixed route uses only a currently observed Save button.
            await agent.prepare_from_plan(session.id, MockPlanner._step(
                session.objective, desktop.observe())[0])
        else:
            await agent.prepare(session.id)
        if case == "revoke":
            agent.permissions.revoke("benchmark.exe")
        if case == "switched":
            desktop.window += 1
        if case == "adaptive":
            first = await agent.run(session.id, expected_revision=1)
            if first.state != SessionState.WAITING_FOR_USER:
                raise RuntimeError("Adaptive fixture did not require a second review")
            result = await agent.run(session.id, expected_revision=2)
            approvals = 2
        else:
            result = await agent.run(session.id)
            approvals = 1
        events = memory.list_events(session.id)
        return {
            "scenario": case, "state": result.state.value,
            "verified_actions": sum(e["type"] == "action.verified" for e in events),
            "dispatches": desktop.actions, "approvals": approvals,
            "milliseconds": round((time.perf_counter() - started) * 1000, 3),
            "evidence_events": len(events),
        }
    finally:
        memory.close()


async def run_suite(repeats: int = 5) -> dict:
    if not (1 <= repeats <= 100):
        raise ValueError("repeats must be between 1 and 100")
    with tempfile.TemporaryDirectory(prefix="piko-m4-") as workdir:
        rows = []
        for i in range(repeats):
            for case in ("normal", "already_saved", "revoke", "switched", "adaptive"):
                rows.append(await run_case(case, Path(workdir) / str(i)))
    # These are deterministic contract expectations, not estimates of real
    # model performance, UIA latency or success rates on consumer hardware.
    # Approval is counted even when fail-closed checks prevent input dispatch.
    # Distinguish user review count from executed native actions.
    expected = {"normal": ("completed", 1, 1),
                "already_saved": ("failed", 0, 1),
                "revoke": ("failed", 0, 1),
                "switched": ("failed", 0, 1),
                "adaptive": ("completed", 2, 2)}
    for row in rows:
        state, dispatched, approvals = expected[row["scenario"]]
        row["contract_passed"] = (row["state"] == state
                                  and row["dispatches"] == dispatched
                                  and row["approvals"] == approvals
                                  and row["verified_actions"] == dispatched)
    return {
        "benchmark": "PIKO_M4_MOCK_UIA",
        "real_windows": False, "real_ollama": False,
        "repeats": repeats, "cases": len(rows),
        "passed": sum(x["contract_passed"] for x in rows),
        "pass_rate": round(sum(x["contract_passed"] for x in rows) / len(rows), 4),
        "median_ms": round(statistics.median(x["milliseconds"] for x in rows), 3),
        "scenarios": rows,
    }


def main():
    parser = argparse.ArgumentParser(description="Controlled M4 benchmark; not real app performance")
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--assert-contracts", action="store_true")
    args = parser.parse_args()
    result = asyncio.run(run_suite(args.repeats))
    payload = json.dumps(result, indent=2)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(payload + "\n", encoding="utf-8")
    print(payload)
    if args.assert_contracts and result["passed"] != result["cases"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
