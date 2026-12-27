"""Strict boundaries between model-generated intent and executable operations."""
from __future__ import annotations

from datetime import datetime, timezone
from enum import StrEnum
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def now() -> datetime:
    return datetime.now(timezone.utc)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SessionState(StrEnum):
    IDLE = "idle"
    OBSERVING = "observing"
    ANALYZING = "analyzing"
    PLANNING = "planning"
    EXECUTING = "executing"
    VERIFYING = "verifying"
    PAUSED = "paused"
    WAITING_FOR_USER = "waiting_for_user"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class ActionKind(StrEnum):
    CLICK = "ui.click"
    SET_TEXT = "ui.set_text"
    HOTKEY = "keyboard.hotkey"
    WAIT = "wait.condition"


class Expectation(StrictModel):
    """A directly observable UIA property, not a language-model judgement."""
    automation_id: str = Field(min_length=1, max_length=128)
    property: Literal["exists", "text_equals", "text_contains", "enabled", "window_title_changed", "structure_changed", "changed", "shows_number"]
    value: str | bool | None = None

    @model_validator(mode="after")
    def validate_value(self) -> "Expectation":
        if self.property in {"text_equals", "text_contains", "window_title_changed"} and not isinstance(self.value, str):
            raise ValueError("Text expectations require a string value")
        if self.property == "shows_number" and not (
                isinstance(self.value, str) and any(c in "0123456789" for c in self.value)):
            raise ValueError("A number check requires a number")
        if self.property == "enabled" and not isinstance(self.value, bool):
            raise ValueError("Enabled expectation requires a boolean")
        if self.property == "structure_changed" and (self.automation_id != "@window" or self.value is not None):
            raise ValueError("Structure checks require @window and no value")
        if self.property == "changed" and self.value is not None:
            raise ValueError("A change is compared with the window before the action, not with a value")
        return self


class Action(StrictModel):
    kind: ActionKind
    automation_id: str | None = Field(default=None, max_length=128)
    text: str | None = Field(default=None, max_length=2000)
    # A single-line field is filled. A text area is added to, so nobody loses a page of notes.
    mode: Literal["replace", "append"] = "replace"
    keys: list[str] = Field(default_factory=list, max_length=3)
    timeout_seconds: float = Field(default=5, ge=0.1, le=15)
    # The name a person reads on the control. Only shown, never used to find it.
    label: str | None = Field(default=None, max_length=120)
    expected: Expectation

    @model_validator(mode="after")
    def validate_action(self) -> "Action":
        if self.kind in {ActionKind.CLICK, ActionKind.SET_TEXT} and not self.automation_id:
            raise ValueError("UI actions require an automation_id")
        if self.kind == ActionKind.SET_TEXT and self.text is None:
            raise ValueError("Text action requires text")
        if self.kind == ActionKind.HOTKEY and not self.keys:
            raise ValueError("Hotkey action requires keys")
        if self.kind != ActionKind.HOTKEY and self.keys:
            raise ValueError("Unexpected keys")
        if self.kind != ActionKind.SET_TEXT and self.text is not None:
            raise ValueError("Unexpected text")
        if self.kind != ActionKind.SET_TEXT and self.mode != "replace":
            raise ValueError("Only text can be appended")
        return self


class Plan(StrictModel):
    objective: str = Field(min_length=1, max_length=500)
    explanation: str = Field(min_length=1, max_length=2000)
    actions: list[Action] = Field(min_length=1, max_length=24)
    # True when the goal needs controls that only appear after these steps.
    # Piko then looks again and asks for a new approval.
    continues: bool = False


class UIElement(StrictModel):
    automation_id: str
    name: str = ""
    control_type: str = ""
    value: str | None = None
    enabled: bool = True
    is_password: bool = False
    # What Windows says the control can do. None means that it was not asked.
    editable: bool | None = None
    clickable: bool | None = None
    # "on", "off", "selected", "open" or "closed", when the control has a state.
    state: str | None = None
    # A place for many lines: Piko adds to it, and never replaces what is there.
    multiline: bool = False
    # Screen coordinates from Windows UI Automation, not model-generated targets.
    bounds: tuple[int, int, int, int] | None = None


class Observation(StrictModel):
    timestamp: datetime = Field(default_factory=now)
    window_title: str
    process_id: int
    executable: str
    # Native window identity; required for any real Windows input dispatch.
    window_handle: int | None = None
    # Process creation time detects PID reuse across observation and dispatch.
    process_started_at: float | None = None
    elements: list[UIElement]
    image_base64: str | None = Field(default=None, exclude=True)
    capture_bounds: tuple[int, int, int, int] | None = None


class ActionStatus(StrEnum):
    REQUESTED = "action_requested"
    DISPATCHED = "action_dispatched"
    EXECUTED = "action_executed"
    OUTCOME_OBSERVED = "outcome_observed"
    OUTCOME_VERIFIED = "outcome_verified"
    FAILED = "action_failed"


class ActionResult(StrictModel):
    status: ActionStatus
    explanation: str
    timestamp: datetime = Field(default_factory=now)


class Session(StrictModel):
    id: str = Field(default_factory=lambda: uuid4().hex)
    objective: str
    state: SessionState = SessionState.IDLE
    app_executable: str
    # Optional, user-selected top-level Win32 HWND (validated with PID + process start).
    target_window_handle: int | None = Field(default=None, ge=1)
    target_process_id: int | None = Field(default=None, ge=1)
    target_process_started_at: float | None = Field(default=None, ge=0)
    allow_activate: bool = False
    created_at: datetime = Field(default_factory=now)
    updated_at: datetime = Field(default_factory=now)
    plan: Plan | None = None
    next_action: int = 0
    adaptive: bool = False
    route_revision: int = Field(default=0, ge=0, le=8)
    route_continues: bool = False
    verified_total: int = Field(default=0, ge=0, le=192)
    error: str | None = None


class Event(StrictModel):
    type: str
    session_id: str
    timestamp: datetime = Field(default_factory=now)
    payload: dict[str, str | int | bool | float | None] = Field(default_factory=dict)


class AccessProfile(StrEnum):
    OBSERVE = "observe"
    LIMITED = "limited"
    FULL = "full"


class Grant(StrictModel):
    executable: str = Field(min_length=1)
    profile: AccessProfile = AccessProfile.LIMITED
    expires_at: datetime | None = None
    session_id: str | None = None

    @field_validator("executable")
    @classmethod
    def normalize_executable(cls, v: str) -> str:
        if "/" in v or "\\" in v:
            raise ValueError("Grant executable must be a basename, e.g. notepad.exe")
        return v.casefold()
