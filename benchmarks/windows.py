"""Native controlled WinForms reliability measurement; no real Ollama model.

Explicit opt-in only: this module launches the repository testbench and uses
the actual Windows UI Automation bridge. Never points at user applications.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class FixedPlanner:
    async def plan(self, objective, observation, scene_summary=None):
        from piko.contracts import Action, Expectation, Plan
        return Plan(objective=objective, explanation="Controlled WinForms save",
                    actions=[
                        Action(kind="ui.set_text", automation_id="NameInput", text="Piko benchmark",
                               expected=Expectation(automation_id="NameInput",
                                                    property="text_equals", value="Piko benchmark")),
                        Action(kind="ui.click", automation_id="SaveButton",
                               expected=Expectation(automation_id="StatusLabel",
                                                    property="text_equals", value="Saved: Piko benchmark")),
                    ])


async def measure_one(index: int, root: Path) -> dict:
    from pywinauto import Desktop
    from piko.contracts import Expectation, Grant, SessionState
    from piko.memory import LocalMemory
    from piko.orchestrator import Agent
    from piko.permissions import PermissionManager
    from piko.verification import verify
    from piko.windows import WindowsDesktop

    title = "PIKO M4 CONTROLLED BENCHMARK " + str(index)
    process = subprocess.Popen(
        ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
         "-File", str(ROOT / "examples/testbench.ps1"), "-Title", title],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
    )
    store = None
    started = time.perf_counter()
    try:
        window = Desktop(backend="uia").window(title=title)
        window.wait("visible enabled", timeout=30)
        window.set_focus()
        bridge = WindowsDesktop()
        first = bridge.observe()
        if first.window_title != title or first.process_id != process.pid:
            raise RuntimeError("The controlled window identity did not match")
        store = LocalMemory(root / ("run-" + str(index) + ".db"))
        agent = Agent(bridge, FixedPlanner(), store, PermissionManager())
        session = agent.create("Controlled name-entry and save",
                               first.executable, target_window_handle=first.window_handle,
                               target_process_id=first.process_id,
                               target_process_started_at=first.process_started_at,
                               allow_activate=True)
        agent.permissions.grant(Grant(executable=first.executable, session_id=session.id))
        review = await agent.prepare(session.id)
        if review.state != SessionState.WAITING_FOR_USER:
            raise RuntimeError("The controlled route was not reviewable")
        result = await agent.run(session.id)
        verified, _ = verify(Expectation(automation_id="StatusLabel",
                                        property="text_equals",
                                        value="Saved: Piko benchmark"), bridge.observe())
        events = store.list_events(session.id)
        return {
            "iteration": index, "state": result.state.value,
            "verified_goal": bool(verified),
            "verified_actions": sum(e["type"] == "action.verified" for e in events),
            "elapsed_ms": round((time.perf_counter() - started) * 1000, 3),
            "contract_passed": (result.state == SessionState.COMPLETED
                                and verified
                                and sum(e["type"] == "action.verified" for e in events) == 2),
        }
    finally:
        if store is not None:
            store.close()
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()


async def run(repeats: int) -> dict:
    if sys.platform != "win32" or os.getenv("PIKO_GUI_SMOKE") != "1":
        raise RuntimeError("Explicit Windows interactive PIKO_GUI_SMOKE=1 is required")
    if not 1 <= repeats <= 20:
        raise ValueError("repeats must be between 1 and 20")
    with tempfile.TemporaryDirectory(prefix="piko-m4-windows-") as directory:
        rows = [await measure_one(i, Path(directory)) for i in range(repeats)]
    return {
        "benchmark": "PIKO_M4_NATIVE_WINFORMS", "real_windows_uia": True,
        "real_ollama": False, "iterations": repeats,
        "pass_count": sum(row["contract_passed"] for row in rows),
        "pass_rate": round(sum(row["contract_passed"] for row in rows) / repeats, 4),
        "median_ms": round(statistics.median(row["elapsed_ms"] for row in rows), 3),
        "results": rows,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repeats", type=int, default=2)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--assert-contracts", action="store_true")
    args = parser.parse_args()
    result = asyncio.run(run(args.repeats))
    body = json.dumps(result, indent=2)
    if args.output:
        args.output.parent.mkdir(exist_ok=True, parents=True)
        args.output.write_text(body + "\n", encoding="utf-8")
    print(body)
    if args.assert_contracts and result["pass_count"] != result["iterations"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
