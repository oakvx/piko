"""Adaptive steps must never turn a stale approval into input authorization."""
import asyncio

import httpx
import pytest

from piko.api import create_app
from piko.contracts import Action, Expectation, Grant, Observation, Plan, SessionState, UIElement
from piko.memory import LocalMemory
from piko.orchestrator import Agent
from piko.permissions import PermissionManager
from piko.state import InvalidTransition


class Desktop:
    def __init__(self):
        self.screen = "menu"
        self.window = 100
        self.actions = []
        self.saved = False
        self.fail_navigation = False

    def observe(self, include_image=False):
        if self.screen == "menu":
            elements = [UIElement(automation_id="Open")]
        elif self.screen == "replacement":
            elements = [UIElement(automation_id="OpenNew")]
        else:
            elements = [UIElement(automation_id="Save"),
                        UIElement(automation_id="Status", value="Saved" if self.saved else "Pending")]
        return Observation(window_title="Demo", executable="demo.exe", process_id=9,
                           window_handle=self.window, process_started_at=10.0, elements=elements)

    def execute(self, action):
        self.actions.append(action.automation_id)
        if action.automation_id in {"Open", "OpenNew"} and not self.fail_navigation:
            self.screen = "editor"
        elif action.automation_id == "Save":
            self.saved = True

    def emergency_release(self):
        pass


class Planner:
    def __init__(self):
        self.reasons = []
        self.wait = None

    async def close(self):
        pass

    async def plan_step(self, objective, observation, scene_summary=None, *, verified_steps, reason,
                        done=None):
        self.reasons.append(reason)
        if self.wait is not None and reason != "initial":
            await self.wait.wait()
        ids = {e.automation_id for e in observation.elements}
        if "Save" in ids:
            return Plan(objective=objective, explanation="Save the result", actions=[
                Action(kind="ui.click", automation_id="Save", timeout_seconds=0.1,
                       expected=Expectation(automation_id="Status", property="text_equals", value="Saved"))
            ]), False
        target = "Open" if "Open" in ids else "OpenNew"
        return Plan(objective=objective, explanation="Open editor", actions=[
            Action(kind="ui.click", automation_id=target, timeout_seconds=0.1,
                   expected=Expectation(automation_id="@window", property="structure_changed"))
        ]), True


@pytest.fixture
def runtime(tmp_path):
    desktop, planner = Desktop(), Planner()
    memory = LocalMemory(tmp_path / "adaptive.db")
    agent = Agent(desktop, planner, memory, PermissionManager())
    session = agent.create("Open and save", "demo.exe", adaptive=True)
    agent.permissions.grant(Grant(executable="demo.exe", session_id=session.id))
    yield agent, session.id, desktop, planner, memory
    memory.close()


@pytest.mark.asyncio
async def test_navigation_exposes_new_target_and_requires_fresh_approval(runtime):
    agent, sid, desktop, planner, memory = runtime
    first = await agent.prepare(sid)
    assert first.state == SessionState.WAITING_FOR_USER
    assert first.route_revision == 1
    assert desktop.actions == []
    second = await agent.run(sid, expected_revision=1)
    assert second.state == SessionState.WAITING_FOR_USER
    assert second.route_revision == 2
    assert second.verified_total == 1
    assert second.plan.actions[0].automation_id == "Save"
    assert desktop.actions == ["Open"]
    with pytest.raises(InvalidTransition):
        await agent.run(sid, expected_revision=1)
    with pytest.raises(InvalidTransition):
        await agent.run(sid)
    assert desktop.actions == ["Open"]
    result = await agent.run(sid, expected_revision=2)
    assert result.state == SessionState.COMPLETED
    assert result.verified_total == 2
    assert desktop.saved
    assert planner.reasons == ["initial", "step_verified"]
    revisions = [e["payload"]["revision"] for e in memory.list_events(sid)
                 if e["type"] == "action.verified"]
    assert revisions == [1, 2]


@pytest.mark.asyncio
async def test_missing_target_replans_without_dispatch(runtime):
    agent, sid, desktop, planner, _ = runtime
    await agent.prepare(sid)
    desktop.screen = "replacement"
    replacement = await agent.run(sid, expected_revision=1)
    assert replacement.state == SessionState.WAITING_FOR_USER
    assert replacement.route_revision == 2
    assert replacement.plan.actions[0].automation_id == "OpenNew"
    assert desktop.actions == []
    assert planner.reasons == ["initial", "target_missing"]


@pytest.mark.asyncio
async def test_changed_window_is_not_a_replanning_opportunity(runtime):
    agent, sid, desktop, planner, _ = runtime
    await agent.prepare(sid)
    desktop.window += 1
    result = await agent.run(sid, expected_revision=1)
    assert result.state == SessionState.FAILED
    assert desktop.actions == []
    assert planner.reasons == ["initial"]


@pytest.mark.asyncio
async def test_revoked_permission_blocks_input_and_replanning(runtime):
    agent, sid, desktop, planner, _ = runtime
    await agent.prepare(sid)
    agent.permissions.revoke("demo.exe")
    result = await agent.run(sid, expected_revision=1)
    assert result.state == SessionState.FAILED
    assert desktop.actions == []
    assert planner.reasons == ["initial"]


@pytest.mark.asyncio
async def test_unverified_dispatch_is_not_retried(runtime):
    agent, sid, desktop, planner, _ = runtime
    await agent.prepare(sid)
    desktop.fail_navigation = True
    result = await agent.run(sid, expected_revision=1)
    assert result.state == SessionState.FAILED
    assert desktop.actions == ["Open"]
    assert planner.reasons == ["initial"]


@pytest.mark.asyncio
async def test_cancel_during_inference_never_publishes_next_route(runtime):
    agent, sid, desktop, planner, _ = runtime
    await agent.prepare(sid)
    planner.wait = asyncio.Event()
    job = asyncio.create_task(agent.run(sid, expected_revision=1))
    try:
        for _ in range(100):
            if planner.reasons == ["initial", "step_verified"]:
                break
            await asyncio.sleep(0.01)
        assert planner.reasons == ["initial", "step_verified"]
        agent.stop(sid)
    finally:
        planner.wait.set()
    result = await asyncio.wait_for(job, timeout=2)
    assert result.state == SessionState.CANCELLED
    assert desktop.actions == ["Open"]


@pytest.mark.asyncio
async def test_revision_limit_stops_replacement_loop(runtime):
    agent, sid, desktop, planner, _ = runtime
    await agent.prepare(sid)
    for n in range(1, 9):
        desktop.screen = "replacement" if n % 2 else "menu"
        result = await agent.run(sid, expected_revision=n)
        if n < 8:
            assert result.state == SessionState.WAITING_FOR_USER
            assert result.route_revision == n + 1
    assert result.state == SessionState.FAILED
    assert "limit" in result.error
    assert desktop.actions == []
    assert len(planner.reasons) == 8


@pytest.mark.asyncio
async def test_navigation_checkpoint_cannot_be_final(runtime):
    agent, sid, desktop, planner, _ = runtime
    original = planner.plan_step

    async def invalid(*args, **kwargs):
        plan, _ = await original(*args, **kwargs)
        return plan, False

    planner.plan_step = invalid
    with pytest.raises(ValueError, match="intermediate"):
        await agent.prepare(sid)
    assert agent.sessions[sid].state == SessionState.FAILED
    assert desktop.actions == []


@pytest.mark.asyncio
async def test_api_requires_matching_revision(tmp_path):
    desktop, planner = Desktop(), Planner()
    app = create_app(token="a" * 36, reasoning_model="fixture", desktop=desktop,
                     inference=planner, root=tmp_path)
    auth = {"Authorization": "Bearer " + "a" * 36}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                 base_url="http://test", headers=auth) as client:
        created = await client.post("/sessions", json={"objective": "Open and save",
                                     "executable": "demo.exe", "adaptive": True})
        assert created.status_code == 200
        sid = created.json()["id"]
        assert (await client.post("/permissions", json={"executable": "demo.exe",
                                  "session_id": sid, "profile": "limited"})).status_code == 200
        assert (await client.post(f"/sessions/{sid}/plan")).json()["route_revision"] == 1
        assert (await client.post(f"/sessions/{sid}/execute")).status_code == 409
        assert (await client.post(f"/sessions/{sid}/execute",
                                  json={"route_revision": 0})).status_code == 409
        assert desktop.actions == []
        assert (await client.post(f"/sessions/{sid}/execute",
                                  json={"route_revision": 1})).status_code == 200
        for _ in range(100):
            current = (await client.get(f"/sessions/{sid}")).json()
            if current["route_revision"] == 2:
                break
            await asyncio.sleep(0.02)
        assert current["route_revision"] == 2
        assert current["state"] == "waiting_for_user"
        assert (await client.post(f"/sessions/{sid}/execute",
                                  json={"route_revision": 1})).status_code == 409
        assert (await client.post(f"/sessions/{sid}/save-skill", json={
            "slug": "partial", "description": "Incomplete route"})).status_code == 409
        assert desktop.actions == ["Open"]
