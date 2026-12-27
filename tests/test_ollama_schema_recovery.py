"""Offline regressions for real Ollama schema failures observed on Windows.

These tests mock the HTTP TRANSPORT only; they are not evidence of model
inference. The separate Windows real-Ollama workflow still must pass.
"""
from __future__ import annotations

import json
from unittest.mock import AsyncMock

import httpx
import pytest

from piko.contracts import Observation, UIElement
from piko.ollama import CONTEXT_TOKENS, InferenceError, OllamaProvider


class FakeResponse:
    status_code = 200

    def __init__(self, content: str):
        self.content = content

    def raise_for_status(self):
        return None

    def json(self):
        return {"message": {"content": self.content}}


class FakeClient:
    def __init__(self, replies: list[str]):
        self.replies = replies
        self.payloads: list[dict] = []

    async def post(self, path: str, json: dict):
        assert path == "/api/chat"
        self.payloads.append(json)
        return FakeResponse(self.replies.pop(0))

    async def aclose(self):
        pass


def example_observation() -> Observation:
    return Observation(
        executable="demo.exe", process_id=1, window_title="Controlled",
        elements=[
            UIElement(automation_id="NameInput", control_type="Edit", name="Name", value=""),
            UIElement(automation_id="SaveButton", control_type="Button", name="Save"),
            UIElement(automation_id="StatusLabel", control_type="Text", value="Waiting"),
        ],
    )


def answer(*steps: dict, finished: bool = True, summary: str = "Press Save.") -> str:
    return json.dumps({"summary": summary, "steps": list(steps), "finished": finished})


SAVE = {"do": "click", "on": "Save"}


def provider_with(*replies: str) -> tuple[OllamaProvider, FakeClient]:
    provider, fake = OllamaProvider("qwen3:4b"), FakeClient(list(replies))
    provider.client = fake
    return provider, fake


@pytest.mark.asyncio
async def test_broken_answer_is_refused_then_asked_once_more():
    provider, fake = provider_with('{"summary":', answer(SAVE))
    plan = await provider.plan("Click Save", example_observation())
    assert [a.automation_id for a in plan.actions] == ["SaveButton"]
    assert len(fake.payloads) == 2
    assert "refused" in fake.payloads[1]["messages"][-1]["content"]
    assert provider.last_latency_ms is not None and provider.last_latency_ms >= 0


@pytest.mark.asyncio
@pytest.mark.parametrize("bad", [
    {"do": "click", "on": "Delete all"}, {"do": "click"}, {"do": "click", "on": "StatusLabel"},
    {"do": "type", "on": "Save", "text": "x"}, {"do": "type", "on": "Name"},
    {"do": "press", "key": "alt+f4"}, {"do": "run", "on": "Name"}, {"on": "Save"},
])
async def test_answer_outside_the_offered_choices_never_becomes_a_route(bad):
    provider, fake = provider_with(answer(SAVE, bad), answer(SAVE, bad))
    with pytest.raises(InferenceError, match="Nothing was done"):
        await provider.plan("Click Save", example_observation())
    assert len(fake.payloads) == 2


@pytest.mark.asyncio
async def test_refused_answers_do_not_leak_what_the_model_wrote():
    sensitive = "PRIVATE_SCREEN_TEXT"
    bad = answer({"do": "click", "on": "Nowhere", "text": sensitive}, summary=sensitive)
    provider, fake = provider_with(bad, bad)
    with pytest.raises(InferenceError) as error:
        await provider.plan("Click Save", example_observation())
    assert sensitive not in str(error.value)
    assert sensitive not in fake.payloads[1]["messages"][-1]["content"]


@pytest.mark.asyncio
async def test_question_offers_only_real_controls_and_enough_room():
    provider, fake = provider_with(answer(SAVE))
    await provider.plan("Click Save", example_observation())
    payload = fake.payloads[0]
    click, typing, press = payload["format"]["properties"]["steps"]["items"]["anyOf"]
    assert click["properties"]["on"]["enum"] == ["Name", "Save"]
    assert typing["properties"]["on"]["enum"] == ["Name"]
    assert "enter" in press["properties"]["key"]["enum"]
    # Ollama silently cuts a long question at its own default size.
    assert payload["options"]["num_ctx"] == CONTEXT_TOKENS
    assert payload["think"] is False and payload["stream"] is False
    assert payload["options"]["temperature"] == 0


@pytest.mark.asyncio
async def test_password_fields_are_never_shown_to_the_model():
    observation = example_observation()
    observation.elements.append(UIElement(
        automation_id="PrivateControl", name="Your password", control_type="Edit", is_password=True))
    provider, fake = provider_with("{}", answer(SAVE))
    await provider.plan("Click Save", observation)
    sent = json.dumps(fake.payloads)
    assert "PrivateControl" not in sent and "Your password" not in sent


@pytest.mark.asyncio
async def test_every_step_waits_for_a_change_that_piko_chose():
    provider, _ = provider_with(answer({"do": "type", "on": "Name", "text": "Ada"}, SAVE))
    plan = await provider.plan("Write Ada and save", example_observation())
    typing, click = plan.actions
    assert (typing.expected.automation_id, typing.expected.property, typing.expected.value) == (
        "NameInput", "text_contains", "Ada")
    assert (click.expected.automation_id, click.expected.property) == ("@window", "changed")
    assert not plan.continues


@pytest.mark.asyncio
async def test_no_way_and_nothing_readable_are_said_plainly():
    provider, _ = provider_with(answer())
    with pytest.raises(InferenceError, match="I see no way"):
        await provider.plan("Order a pizza", example_observation())
    provider, fake = provider_with()
    with pytest.raises(InferenceError, match="does not describe its buttons"):
        await provider.plan("Click Save", example_observation().model_copy(update={"elements": []}))
    assert fake.payloads == []


@pytest.mark.asyncio
@pytest.mark.parametrize("failure, words", [
    (httpx.ConnectError("x"), "Ollama is not running"),
    (httpx.ReadTimeout("x"), "took too long"),
])
async def test_ollama_problems_say_what_to_do(failure, words):
    class Broken(FakeClient):
        async def post(self, path, json):
            raise failure
    provider = OllamaProvider("qwen3:4b")
    provider.client = Broken([])
    with pytest.raises(InferenceError, match=words):
        await provider.plan("Click Save", example_observation())


@pytest.mark.asyncio
async def test_missing_model_is_named():
    provider, fake = provider_with("")
    FakeResponse.status_code = 404
    try:
        with pytest.raises(InferenceError, match="qwen3:4b is not installed"):
            await provider.plan("Click Save", example_observation())
    finally:
        FakeResponse.status_code = 200


@pytest.mark.asyncio
async def test_vision_summary_is_bounded_and_repaired_with_one_retry():
    provider = OllamaProvider("text", vision_model="vision")
    provider.capabilities = AsyncMock(return_value=["vision"])
    fake = FakeClient([
        json.dumps({"summary": "verbose " * 80}),
        json.dumps({"summary": "SAVE button. Status: Waiting."}),
    ])
    provider.client = fake
    try:
        image = example_observation().model_copy(update={"image_base64": "aGVsbG8="})
        summary = await provider.interpret(image)
        assert "SAVE" in summary and "Waiting" in summary
        assert len(fake.payloads) == 2
        assert fake.payloads[0]["options"]["num_predict"] == 256
        assert "at most 25 words" in fake.payloads[0]["messages"][0]["content"]
    finally:
        await provider.close()


@pytest.mark.asyncio
async def test_explicit_firefox_tab_close_is_reviewed_typed_plan_without_model():
    from piko.contracts import Grant
    from piko.permissions import PermissionManager
    from piko.verification import verify

    provider = OllamaProvider("qwen3:4b")
    fake = FakeClient([])  # Any call to Ollama would fail the test.
    provider.client = fake
    old = Observation(
        executable="firefox.exe", process_id=15, window_handle=840,
        process_started_at=123.5, window_title="Example tab — Mozilla Firefox",
        elements=[],
    )
    try:
        route = await provider.plan("chiudi la scheda", old)
        assert not fake.payloads
        assert len(route.actions) == 1
        action = route.actions[0]
        assert action.kind.value == "keyboard.hotkey"
        assert action.keys == ["ctrl", "w"]
        assert action.expected.automation_id == "@window"
        assert action.expected.property == "window_title_changed"
        assert action.expected.value == old.window_title
        assert not verify(action.expected, old)[0]
        assert verify(action.expected, old.model_copy(update={
            "window_title": "New tab — Mozilla Firefox",
        }))[0]

        permissions = PermissionManager()
        permissions.grant(Grant(executable=old.executable, session_id="reviewed"))
        permissions.check(old.executable, "reviewed", action)
    finally:
        await provider.close()


@pytest.mark.asyncio
async def test_tab_close_intent_never_authorizes_other_apps_or_extra_instructions():
    provider = OllamaProvider("qwen3:4b")
    fake = FakeClient(['not-json'] * 4)
    provider.client = fake
    try:
        notepad = Observation(
            executable="notepad.exe", process_id=2, window_title="Notepad",
            elements=[UIElement(automation_id="Edit", control_type="Edit", name="Edit")],
        )
        with pytest.raises(InferenceError, match="did not follow the format"):
            await provider.plan("chiudi la scheda", notepad)
        assert len(fake.payloads) == 2
        firefox = notepad.model_copy(update={
            "executable": "firefox.exe", "window_title": "Example - Firefox",
        })
        with pytest.raises(InferenceError, match="did not follow the format"):
            await provider.plan("non chiudere la scheda", firefox)
        assert len(fake.payloads) == 4
    finally:
        await provider.close()


@pytest.mark.asyncio
async def test_browser_tab_close_skips_vision_capture_and_waits_for_route_review(tmp_path):
    from piko.contracts import Grant, SessionState
    from piko.memory import LocalMemory
    from piko.orchestrator import Agent
    from piko.permissions import PermissionManager

    class BrowserDesktop:
        def __init__(self):
            self.capture_requested = False

        def observe(self, include_image=False):
            self.capture_requested |= include_image
            return Observation(executable="firefox.exe", process_id=9,
                               window_title="Release preview — Mozilla Firefox",
                               elements=[])

    desktop = BrowserDesktop()
    model = OllamaProvider("qwen3:4b", vision_model="qwen3-vl:2b-instruct")
    model.client = FakeClient([])  # Neither role may be called.
    memory = LocalMemory(tmp_path / "safe-shortcut.db")
    permission = PermissionManager()
    agent = Agent(desktop, model, memory, permission, vision=model.interpret)
    try:
        session = agent.create("chiudi la scheda", "firefox.exe")
        permission.grant(Grant(executable="firefox.exe", session_id=session.id))
        prepared = await agent.prepare(session.id)
        assert prepared.state == SessionState.WAITING_FOR_USER
        assert prepared.plan is not None
        assert prepared.plan.actions[0].keys == ["ctrl", "w"]
        assert not desktop.capture_requested
        assert not model.client.payloads
    finally:
        await model.close()
        memory.close()
