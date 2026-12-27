"""Real observe → plan → authorize → execute → observe → verify control path."""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Protocol

from piko.contracts import ActionKind, Event, Observation, Plan, Session, SessionState
from piko.memory import LocalMemory
from piko.permissions import PermissionManager
from piko.perception import OcrReader
from piko.planning import describe
from piko.platforms import Desktop
from piko.state import InvalidTransition, transition
from piko.verification import verify, verify_transition

logger = logging.getLogger(__name__)
MAX_ADAPTIVE_ROUTES = 8
# A reviewed control may need a moment to come back while the program redraws itself.
TARGET_WAIT_SECONDS = 3.0
# With this many readable controls, a slow description of the pixels adds nothing.
ENOUGH_CONTROLS = 5


class Planner(Protocol):
    async def plan(self, objective: str, observation: Observation,
                   scene_summary: str | None = None) -> Plan: ...


class Agent:
    def __init__(self, desktop: Desktop, planner: Planner, memory: LocalMemory,
                 permissions: PermissionManager, *, vision: Callable[[Observation], Awaitable[str]] | None = None,
                 ocr: OcrReader | None = None) -> None:
        self.desktop = desktop
        self.planner = planner
        self.memory = memory
        self.permissions = permissions
        self.vision = vision
        self.ocr = ocr
        # Recovered sessions are historical only: LocalMemory marks every
        # nonterminal session failed because plans and grants are not persisted.
        self.sessions: dict[str, Session] = {
            session.id: session for session in self.memory.list_sessions()
        }
        self._active_lock = asyncio.Lock()
        self._cancel: dict[str, asyncio.Event] = {}
        self._pause: dict[str, asyncio.Event] = {}
        # A grant is app-scoped, but a reviewed plan must be bound to the
        # SPECIFIC foreground window/process lifetime observed at review.
        # This identity is ephemeral, never persisted or restored on restart.
        self._approved_windows: dict[str, tuple[int | None, int, float | None]] = {}
        # What the finished steps were, in words, for the next question to the local
        # model. It can hold typed text, so it never reaches the database.
        self._done: dict[str, list[str]] = {}

    def _state(self, session: Session, target: SessionState) -> Session:
        result = transition(session, target)
        self.sessions[result.id] = result
        self.memory.save(result)
        self.memory.write_event(Event(type=f"session.{target.value}", session_id=result.id,
                                      payload={"state": target.value}))
        return result

    def create(self, objective: str, app_executable: str, *,
               target_window_handle: int | None = None,
               target_process_id: int | None = None,
               target_process_started_at: float | None = None,
               allow_activate: bool = False, adaptive: bool = False) -> Session:
        if not objective.strip() or not app_executable.lower().endswith(".exe"):
            raise ValueError("Objective and .exe application name are required")
        if "/" in app_executable or "\\" in app_executable:
            raise ValueError("Application name must not include paths")
        if allow_activate and target_window_handle is None:
            raise ValueError("Foreground activation requires a selected application window")
        session = Session(objective=objective, app_executable=app_executable.casefold(),
                          target_window_handle=target_window_handle,
                          target_process_id=target_process_id,
                          target_process_started_at=target_process_started_at,
                          allow_activate=allow_activate, adaptive=adaptive)
        self.sessions[session.id] = session
        self.memory.save(session)
        self._cancel[session.id] = asyncio.Event()
        self._pause[session.id] = asyncio.Event()
        return session

    def _observation(self, session: Session, include_image: bool = False) -> Observation:
        # Check consent before screenshot capture, as well as after process
        # identity has been observed. Unauthorized captures must not happen.
        self.permissions.check_observe(session.app_executable, session.id)
        observe_window = getattr(self.desktop, "observe_window", None)
        if session.target_window_handle is not None and observe_window is not None:
            kwargs = {"include_image": include_image}
            if session.target_process_id is not None and session.target_process_started_at is not None:
                kwargs["expected"] = Observation(window_title="",
                    executable=session.app_executable,
                    process_id=session.target_process_id,
                    process_started_at=session.target_process_started_at,
                    window_handle=session.target_window_handle, elements=[])
            observation = observe_window(session.target_window_handle,
                                         session.app_executable, **kwargs)
        else:
            observation = self.desktop.observe(include_image=include_image)
        if observation.executable.casefold() != session.app_executable:
            raise RuntimeError("Authorized application executable changed")
        pinned = self._approved_windows.get(session.id)
        if pinned is not None and (
            observation.window_handle != pinned[0]
            or observation.process_id != pinned[1]
            or observation.process_started_at != pinned[2]
        ):
            # In particular, two WinForms windows share powershell.exe, but
            # consent for one is NOT consent for the second process/window.
            raise RuntimeError("Authorized foreground window instance changed")
        self.permissions.check_observe(observation.executable, session.id)
        if any(e.is_password for e in observation.elements):
            raise RuntimeError("Sensitive password field detected; action blocked")
        return observation

    async def _scene_summary(self, observation: Observation,
                             *, include_vision: bool = True) -> str | None:
        """Transient local perception. OCR never creates executable targets."""
        if not observation.image_base64:
            return None
        sections = []
        if self.ocr is not None:
            # Tesseract is optional; missing runtime fails closed to UIA/vision.
            ocr_text = await asyncio.to_thread(self.ocr.read, observation)
            if ocr_text:
                sections.append("Untrusted OCR text (not action selectors): " + ocr_text)
        if include_vision and self.vision is not None:
            description = await self.vision(observation)
            if description:
                sections.append("Untrusted screenshot description: " + description[:400])
        return "\n".join(sections) if sections else None

    async def _describe_pixels(self, observation: Observation, *, include_vision: bool) -> str | None:
        """Pictures only help where Windows describes almost nothing, and may fail."""
        readable = sum(bool(e.name or e.value) for e in observation.elements)
        try:
            return await self._scene_summary(
                observation, include_vision=include_vision and readable < ENOUGH_CONTROLS)
        except Exception as exc:
            logger.warning("Picture description skipped: %s", type(exc).__name__)
            return None

    async def _unless_stopped(self, session: Session, question: Awaitable):
        """Wait for the local model, but let Stop end the wait at once."""
        answer = asyncio.ensure_future(question)
        stopped = asyncio.ensure_future(self._cancel[session.id].wait())
        try:
            await asyncio.wait({answer, stopped}, return_when=asyncio.FIRST_COMPLETED)
            if self._cancel[session.id].is_set():
                return None
            return await answer
        finally:
            for task in (answer, stopped):
                task.cancel()
            await asyncio.gather(answer, stopped, return_exceptions=True)

    async def _settled(self, session: Session) -> Observation:
        """Look again once a menu or a page that is opening has stopped moving."""
        previous = await asyncio.to_thread(self._observation, session)
        for _ in range(8):
            await asyncio.sleep(0.25)
            current = await asyncio.to_thread(self._observation, session)
            if [(e.automation_id, e.name) for e in current.elements] == [
                    (e.automation_id, e.name) for e in previous.elements]:
                return current
            previous = current
        return previous

    async def prepare(self, session_id: str) -> Session:
        session = self.sessions[session_id]
        if session.state != SessionState.IDLE:
            raise InvalidTransition("Only idle sessions may be planned")
        session = self._state(session, SessionState.OBSERVING)
        try:
            # Explicit, tiny local intents (e.g. closing a selected browser
            # tab) are already fully describable with a typed safe hotkey.
            # Do not run an unnecessary vision model before that plan: it can
            # time out on CPU and would capture pixels for no benefit.
            compiler = getattr(self.planner, "can_compile_without_vision", None)
            skip_vision = bool(callable(compiler) and compiler(
                session.objective, session.app_executable))
            observation = await asyncio.to_thread(self._observation, session, False)
            readable = sum(bool(e.name or e.value) for e in observation.elements)
            if self.ocr or (self.vision and not skip_vision and readable < ENOUGH_CONTROLS):
                observation = await asyncio.to_thread(self._observation, session, True)
            session = self._state(session, SessionState.ANALYZING)
            # Background UIA is usable without foreground focus; fresh pixels
            # are optional and must always remain window-scoped.
            summary = await self._describe_pixels(observation, include_vision=not skip_vision)
            session = self._state(session, SessionState.PLANNING)
            if session.adaptive:
                self._approved_windows[session.id] = (
                    observation.window_handle, observation.process_id,
                    observation.process_started_at,
                )
                return await self._adaptive_review(session, observation, reason="initial",
                                                   scene_summary=summary)
            plan = await self._unless_stopped(
                session, self.planner.plan(session.objective, observation, summary))
            if plan is None:
                return self._state(session, SessionState.CANCELLED)
            if any(a.expected.property == "structure_changed" for a in plan.actions):
                raise ValueError("Navigation checkpoints require adaptive mode")
            # Model cannot request UI controls not observed at planning time.
            known = {el.automation_id for el in observation.elements if not el.is_password}
            for action in plan.actions:
                if action.automation_id and action.automation_id not in known:
                    raise ValueError("Proposed plan references a UIA target absent from the current observation")
            # Capture before the approval boundary; user may change windows
            # during model planning, but run() will refuse the changed one.
            self._approved_windows[session.id] = (
                observation.window_handle, observation.process_id,
                observation.process_started_at,
            )
            session = session.model_copy(update={"plan": plan, "route_continues": plan.continues,
                                                 "route_revision": 1})
            self.sessions[session.id] = session
            session = self._state(session, SessionState.WAITING_FOR_USER)
            return session
        except Exception as exc:
            session = session.model_copy(update={"error": str(exc)})
            self.sessions[session.id] = session
            self._state(session, SessionState.FAILED)
            raise

    async def _adaptive_review(self, session: Session, observation: Observation, *,
                               reason: str, scene_summary: str | None = None) -> Session:
        """Compose the next reviewable route; never dispatch or expand a grant."""
        if self._cancel[session.id].is_set():
            return self._state(session, SessionState.CANCELLED)
        if session.route_revision >= MAX_ADAPTIVE_ROUTES:
            raise RuntimeError("Adaptive route limit reached; start a fresh reviewed session")
        self.permissions.check_observe(session.app_executable, session.id)
        done = list(self._done.get(session.id, []))
        if session.adaptive:
            planner = getattr(self.planner, "plan_step", None)
            if not callable(planner):
                raise RuntimeError("Selected planner does not support adaptive routes")
            answer = await self._unless_stopped(session, planner(
                session.objective, observation, scene_summary,
                verified_steps=session.verified_total, reason=reason, done=done))
        else:
            answer = await self._unless_stopped(session, self.planner.plan(
                session.objective, observation, scene_summary, done=done))
            answer = answer and (answer, answer.continues)
        if answer is None:
            return self._state(session, SessionState.CANCELLED)
        plan, more = answer
        if self._cancel[session.id].is_set():
            return self._state(session, SessionState.CANCELLED)
        # Revalidate typed output independently, then re-observe the pinned
        # window after inference. No new window/app is implicitly authorized.
        plan = Plan.model_validate(plan.model_dump())
        if (plan.objective != session.objective or type(more) is not bool
                or (session.adaptive and len(plan.actions) != 1)):
            raise ValueError("Invalid adaptive step")
        fresh = await asyncio.to_thread(self._observation, session)
        if self._cancel[session.id].is_set():
            return self._state(session, SessionState.CANCELLED)
        def unique_target(snapshot: Observation, key: str) -> bool:
            return sum(e.automation_id == key and not e.is_password
                       for e in snapshot.elements) == 1
        for action in plan.actions:
            self.permissions.check(fresh.executable, session.id, action)
            if action.automation_id and not all(unique_target(x, action.automation_id)
                                                for x in (observation, fresh)):
                raise ValueError("Adaptive action selector is absent or ambiguous")
            expected = action.expected
            if expected.property == "structure_changed":
                if not more or action.kind != ActionKind.CLICK:
                    raise ValueError("A structural checkpoint is only an intermediate navigation click")
            elif expected.property == "window_title_changed":
                if (expected.automation_id != "@window" or more
                        or not getattr(self.planner, "can_compile_without_vision", lambda *_: False)(
                            session.objective, session.app_executable)
                        or action.kind != ActionKind.HOTKEY
                        or [key.casefold() for key in action.keys] != ["ctrl", "w"]
                        or expected.value != observation.window_title
                        or expected.value != fresh.window_title):
                    raise ValueError("Unsupported or stale adaptive title check")
            elif expected.property == "changed" and expected.automation_id == "@window":
                continue
            elif not all(unique_target(x, expected.automation_id) for x in (observation, fresh)):
                raise ValueError("Adaptive verification selector is absent or ambiguous")
        session = session.model_copy(update={
            "plan": plan, "next_action": 0, "route_continues": more,
            "route_revision": session.route_revision + 1, "error": None,
        })
        self.sessions[session.id] = session
        # A fresh explicit review is a new safe execution boundary.
        self._pause[session.id].clear()
        self.memory.write_event(Event(type="route.review_required", session_id=session.id,
                                      payload={"revision": session.route_revision, "reason": reason}))
        return self._state(session, SessionState.WAITING_FOR_USER)

    async def prepare_from_plan(self, session_id: str, plan: Plan) -> Session:
        """Review an existing typed Skill plan without trusting it as executable."""
        session = self.sessions[session_id]
        if session.state != SessionState.IDLE:
            raise InvalidTransition("Only new sessions may review a Skill")
        session = self._state(session, SessionState.OBSERVING)
        try:
            observed = await asyncio.to_thread(self._observation, session)
            session = self._state(session, SessionState.ANALYZING)
            if (session.adaptive or plan.continues
                    or any(a.expected.property == "structure_changed" for a in plan.actions)):
                raise ValueError("Saved Skills cannot use adaptive navigation checkpoints")
            # A saved Skill, like LLM output, is untrusted. Check grants and
            # every currently targeted UIA element before user review.
            known = {e.automation_id for e in observed.elements if not e.is_password}
            for action in plan.actions:
                self.permissions.check(session.app_executable, session.id, action)
                if action.automation_id and action.automation_id not in known:
                    raise RuntimeError(
                        f"This window has no “{action.label or action.automation_id}”, which the "
                        "saved steps need. Open the right page first, then try again.")
            self._approved_windows[session.id] = (
                observed.window_handle, observed.process_id,
                observed.process_started_at,
            )
            session = self._state(session, SessionState.PLANNING)
            session = session.model_copy(update={"plan": plan})
            self.sessions[session.id] = session
            return self._state(session, SessionState.WAITING_FOR_USER)
        except Exception as exc:
            session = session.model_copy(update={"error": str(exc)})
            self.sessions[session.id] = session
            self._state(session, SessionState.FAILED)
            raise

    async def run(self, session_id: str, *, expected_revision: int | None = None) -> Session:
        session = self.sessions[session_id]
        if session.state not in {SessionState.WAITING_FOR_USER, SessionState.PAUSED} or not session.plan:
            raise InvalidTransition("A reviewed plan or paused session is required")
        # A first route has one revision. Once Piko has looked again, an approval must
        # name the route that it approves.
        if (session.state == SessionState.WAITING_FOR_USER
                and (session.adaptive or session.route_revision > 1 or expected_revision is not None)
                and expected_revision != session.route_revision):
            raise InvalidTransition("Approve the current adaptive route revision")
        if session.id not in self._approved_windows:
            raise InvalidTransition("A fresh, window-bound review is required")
        if self._active_lock.locked():
            raise RuntimeError("Another agent session owns desktop input")
        async with self._active_lock:
            begin_session = getattr(self.desktop, "begin_session", None)
            if begin_session is not None:
                begin_session()
            session = self._state(session, SessionState.EXECUTING)
            # Only typed action identity/phase enters the persisted evidence
            # ledger. Never write text inputs, screen content or model plans.
            action_context: tuple[str, int, str] | None = None
            revision = {"revision": session.route_revision}
            try:
                if session.allow_activate:
                    activate = getattr(self.desktop, "activate_window", None)
                    if activate is None:
                        raise RuntimeError("Desktop does not support reviewed-window activation")
                    approved = self._approved_windows[session.id]
                    expected_window = Observation(window_title="",
                        executable=session.app_executable, process_id=approved[1],
                        window_handle=approved[0], process_started_at=approved[2],
                        elements=[])
                    await asyncio.to_thread(activate, expected_window)
                for index in range(session.next_action, len(session.plan.actions)):
                    action = session.plan.actions[index]
                    if self._cancel[session.id].is_set():
                        return self._state(session, SessionState.CANCELLED)
                    if self._pause[session.id].is_set():
                        return self._state(session, SessionState.PAUSED)
                    action_context = (action.kind.value, index, "preflight")
                    before = await asyncio.to_thread(self._observation, session)
                    self.permissions.check(before.executable, session.id, action)
                    # Always observe target again before dispatch; refuse vanished elements.
                    if index and action.automation_id:
                        # The previous step may still be redrawing this window.
                        until = asyncio.get_running_loop().time() + TARGET_WAIT_SECONDS
                        while (asyncio.get_running_loop().time() < until
                               and not self._cancel[session.id].is_set()
                               and not any(e.automation_id == action.automation_id and e.enabled
                                           for e in before.elements)):
                            await asyncio.sleep(0.15)
                            before = await asyncio.to_thread(self._observation, session)
                    observed_ids = [el.automation_id for el in before.elements if not el.is_password]
                    target_missing = bool(action.automation_id and action.automation_id not in observed_ids)
                    if session.adaptive:
                        target_missing = target_missing or bool(
                            action.automation_id and observed_ids.count(action.automation_id) != 1)
                        if action.expected.automation_id != "@window":
                            target_missing = target_missing or observed_ids.count(action.expected.automation_id) != 1
                    if target_missing:
                        if session.adaptive:
                            # No input was dispatched: safe to offer a replacement.
                            # Dispatch/verification failures below remain terminal.
                            action_context = None
                            session = self._state(session, SessionState.PLANNING)
                            return await self._adaptive_review(session, await self._settled(session),
                                                               reason="target_missing")
                        raise RuntimeError(f"UI target disappeared before action {index + 1}")
                    if self._cancel[session.id].is_set():
                        return self._state(session, SessionState.CANCELLED)
                    if self._pause[session.id].is_set():
                        return self._state(session, SessionState.PAUSED)
                    if action.expected.property == "structure_changed" and (
                            not session.adaptive or not session.route_continues
                            or action.kind != ActionKind.CLICK):
                        raise ValueError("Navigation checkpoint outside reviewed adaptive route")
                    if (action.kind != ActionKind.WAIT
                            and verify(action.expected, before)[0]):
                        # The reviewed action's outcome already holds, or its
                        # title baseline is stale. Never repeat an input blindly.
                        if session.adaptive:
                            action_context = None
                            session = self._state(session, SessionState.PLANNING)
                            return await self._adaptive_review(session, await self._settled(session),
                                                               reason="outcome_already_present")
                        raise RuntimeError("Expected action outcome already held before dispatch")
                    self.memory.write_event(Event(type="action.requested", session_id=session.id,
                                                  payload={"action": action.kind.value, "index": index, **revision}))
                    action_context = (action.kind.value, index, "dispatch")
                    # Cancelling wait_for(to_thread(...)) does NOT stop the native
                    # Windows operation. Retain input ownership until the worker
                    # actually exits, including on timeout or coroutine cancellation.
                    guarded_executor = getattr(self.desktop, "execute_observed", None)
                    if guarded_executor is not None:
                        dispatch = asyncio.create_task(
                            asyncio.to_thread(guarded_executor, action, before))
                    else:
                        # Portable test fixture or non-Windows adapter.
                        dispatch = asyncio.create_task(
                            asyncio.to_thread(self.desktop.execute, action))
                    try:
                        await asyncio.wait_for(asyncio.shield(dispatch),
                                               timeout=action.timeout_seconds)
                    except (TimeoutError, asyncio.CancelledError):
                        # A hung UIA call cannot be interrupted safely; waiting is
                        # preferable to releasing the lock while inputs are still active.
                        try:
                            await asyncio.shield(dispatch)
                        except Exception:
                            pass
                        raise
                    self.memory.write_event(Event(type="action.executed", session_id=session.id,
                                                  payload={"action": action.kind.value, "index": index, **revision}))
                    session = self._state(session, SessionState.VERIFYING)
                    action_context = (action.kind.value, index, "verification")
                    deadline = asyncio.get_running_loop().time() + action.timeout_seconds
                    ok = False
                    reason = ""
                    while asyncio.get_running_loop().time() < deadline:
                        if self._cancel[session.id].is_set():
                            return self._state(session, SessionState.CANCELLED)
                        after = await asyncio.to_thread(self._observation, session)
                        ok, reason = verify_transition(action.expected, before, after,
                                                       action_kind=action.kind)
                        if ok:
                            break
                        await asyncio.sleep(0.15)
                    self.memory.write_event(Event(type="verification.completed", session_id=session.id,
                                                  payload={"index": index, "verified": ok, **revision}))
                    if not ok:
                        raise RuntimeError(f"Action {index + 1} not verified: {reason}")
                    session = session.model_copy(update={"next_action": index + 1,
                        "verified_total": session.verified_total + 1})
                    self._done.setdefault(session.id, []).append(describe(action, before))
                    self.sessions[session.id] = session
                    self.memory.save(session)
                    self.memory.write_event(Event(type="action.verified", session_id=session.id,
                                                  payload={"action": action.kind.value, "index": index, **revision}))
                    action_context = None
                    if index + 1 < len(session.plan.actions):
                        session = self._state(session, SessionState.EXECUTING)
                if self._cancel[session.id].is_set():
                    return self._state(session, SessionState.CANCELLED)
                if session.route_continues:
                    # The input lock is held on purpose: nothing else may move the
                    # window that the next route is being written for.
                    session = self._state(session, SessionState.PLANNING)
                    fresh = await self._settled(session)
                    return await self._adaptive_review(session, fresh, reason="step_verified")
                return self._state(session, SessionState.COMPLETED)
            except Exception as exc:
                if self._cancel[session.id].is_set():
                    return self._state(session, SessionState.CANCELLED)
                if action_context is not None:
                    kind, index, phase = action_context
                    self.memory.write_event(Event(type="action.failed", session_id=session.id,
                                                  payload={"action": kind, "index": index,
                                                           "phase": phase, "reason": type(exc).__name__, **revision}))
                session = session.model_copy(update={"error": str(exc)})
                self.sessions[session.id] = session
                self.memory.write_event(Event(type="agent.error", session_id=session.id,
                                              payload={"reason": type(exc).__name__}))
                return self._state(session, SessionState.FAILED)
            finally:
                self.desktop.emergency_release()

    def pause(self, session_id: str) -> None:
        if self.sessions[session_id].state not in {SessionState.EXECUTING, SessionState.VERIFYING}:
            raise InvalidTransition("Only executing sessions can be paused")
        self._pause[session_id].set()

    def resume(self, session_id: str) -> None:
        if self.sessions[session_id].state != SessionState.PAUSED:
            raise InvalidTransition("Only paused sessions can resume")
        self._pause[session_id].clear()

    def stop(self, session_id: str) -> None:
        self._cancel[session_id].set()
        self.desktop.emergency_release()
        session = self.sessions[session_id]
        if session.state in {SessionState.IDLE, SessionState.WAITING_FOR_USER, SessionState.PAUSED}:
            self._state(session, SessionState.CANCELLED)

    def emergency_stop(self) -> None:
        for cancel in self._cancel.values():
            cancel.set()
        for session in list(self.sessions.values()):
            if session.state in {SessionState.IDLE, SessionState.WAITING_FOR_USER, SessionState.PAUSED}:
                self._state(session, SessionState.CANCELLED)
        self.desktop.emergency_release()
