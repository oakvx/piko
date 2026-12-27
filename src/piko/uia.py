"""Read and use the controls of one window through Windows UI Automation.

Every property of every control is fetched in one cached request. Asking control by
control is a separate call into the other program each time, and takes seconds on a
web page.
"""
from __future__ import annotations

import ctypes
import hashlib
import re
from collections import Counter
from collections.abc import Callable, Iterable
from ctypes import wintypes
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from piko.contracts import UIElement

MAX_CONTROLS = 1500
MAX_CHARACTERS = 100_000
_BUTTON_CLASS = re.compile(r"^(button|windowsforms10\.button\..*)$", re.IGNORECASE)
_EDIT_CLASS = re.compile(r"^(edit|richedit.*|windowsforms10\.(edit|richedit).*)$", re.IGNORECASE)
_TEXT_KINDS = frozenset({"Edit", "Document", "ComboBox"})
_NO_DEFAULT_ACTION = frozenset({"", "clickancestor", "click ancestor"})


class ControlUnavailable(RuntimeError):
    pass


def identities(described: Iterable[tuple[str, str, str]]) -> list[str]:
    """One stable name per control, from (automation id, control type, name).

    Windows does not promise unique ids. Twins get their position and how many there
    are, so a list that grew since the review no longer matches and is refused.
    """
    described = list(described)
    first = [automation_id or (f"name::{kind}::{name}" if name else "")
             for automation_id, kind, name in described]
    counts = Counter(first)
    second = [f"name::{kind}::{automation_id}::{name}" if key and counts[key] > 1 and name else key
              for key, (automation_id, kind, name) in zip(first, described)]
    counts, seen = Counter(second), Counter()
    result = []
    for key in second:
        if not key:
            result.append("")
            continue
        seen[key] += 1
        suffix = f"::#{seen[key]}/{counts[key]}" if counts[key] > 1 else ""
        if len(key) + len(suffix) > 128:
            key = key[:88] + "~" + hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]
        result.append(key + suffix)
    return result


@dataclass(frozen=True)
class Control:
    """A control found in the reviewed window, with the ways Windows lets us use it."""
    native: Any
    element: UIElement
    kind: str
    class_name: str
    hwnd: int
    patterns: frozenset[str]

    def is_enabled(self) -> bool:
        return bool(self.native.CurrentIsEnabled)

    def _pattern(self, name: str):
        _, constants = _automation()
        interface = getattr(constants, f"IUIAutomation{name}Pattern")
        found = self.native.GetCurrentPattern(getattr(constants, f"UIA_{name}PatternId"))
        return found.QueryInterface(interface)

    def focus(self) -> None:
        self.native.SetFocus()

    def invoke(self) -> None:
        """Press the control. No pointer moves, so nothing else can receive the click."""
        if self.hwnd and _BUTTON_CLASS.match(self.class_name):
            # A classic button that opens a dialog does not return until the dialog
            # closes. A posted click is delivered to this same button and returns.
            if not ctypes.windll.user32.PostMessageW(wintypes.HWND(self.hwnd), 0x00F5, 0, 0):
                raise ControlUnavailable("Windows did not deliver the click")
            return
        if self.kind == "MenuItem" and "ExpandCollapse" in self.patterns:
            self._pattern("ExpandCollapse").Expand()
        elif "Invoke" in self.patterns:
            self._pattern("Invoke").Invoke()
        elif "Toggle" in self.patterns:
            self._pattern("Toggle").Toggle()
        elif "SelectionItem" in self.patterns:
            self._pattern("SelectionItem").Select()
        elif "ExpandCollapse" in self.patterns:
            pattern = self._pattern("ExpandCollapse")
            pattern.Collapse() if self.element.state == "open" else pattern.Expand()
        elif "LegacyIAccessible" in self.patterns:
            self._pattern("LegacyIAccessible").DoDefaultAction()
        else:
            raise ControlUnavailable("Windows offers no safe way to press this control")

    def write(self, text: str, append: bool, type_keys: Callable[[str], None]) -> None:
        if self.kind == "ComboBox" and not self.element.editable:
            self._choose(text)
            return
        existing = (self.element.value or "").rstrip()
        try:
            self.focus()
        except Exception:
            pass  # some fields take text without the keyboard focus
        if append:
            text = ("\n" if existing else "") + text
        if self.hwnd and _EDIT_CLASS.match(self.class_name):
            self._replace_selection(text, append)
        elif "Value" in self.patterns and not append:
            self._pattern("Value").SetValue(text)
        elif append and "Value" in self.patterns and self.kind == "Edit":
            field = self._pattern("Value")
            field.SetValue((field.CurrentValue or "").rstrip() + text)
        elif append:
            type_keys(text)
        else:
            raise ControlUnavailable("Windows offers no safe way to write in this field")

    def _replace_selection(self, text: str, append: bool) -> None:
        """Hand the text to this exact field: it cannot land in another window."""
        user32 = ctypes.windll.user32
        send = user32.SendMessageTimeoutW
        send.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, ctypes.c_void_p,
                         wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)]
        send.restype = ctypes.c_ssize_t
        answer = ctypes.c_size_t()
        buffer = ctypes.create_unicode_buffer(text.replace("\n", "\r\n"))

        def tell(message: int, wparam: int, lparam) -> int:
            if not send(self.hwnd, message, wparam, lparam, 0x0002, 4000, ctypes.byref(answer)):
                raise ControlUnavailable("The field did not accept the text")
            return answer.value

        if append:
            end = tell(0x000E, 0, None)  # its length: put the cursor after the last character
            tell(0x00B1, end, ctypes.c_void_p(end))
        else:
            tell(0x00B1, 0, ctypes.c_void_p(-1))
        tell(0x00C2, 1, ctypes.cast(buffer, ctypes.c_void_p))

    def _choose(self, text: str) -> None:
        api, constants = _automation()
        pattern = self._pattern("ExpandCollapse")
        pattern.Expand()
        try:
            items = self.native.FindAll(4, api.CreatePropertyCondition(
                constants.UIA_ControlTypePropertyId, constants.UIA_ListItemControlTypeId))
            wanted = text.casefold().strip()
            choices = [items.GetElement(index) for index in range(items.Length)]
            matches = [item for item in choices if (item.CurrentName or "").casefold().strip() == wanted]
            if len(matches) != 1:
                raise ControlUnavailable("The list does not have exactly that choice")
            found = matches[0].GetCurrentPattern(constants.UIA_SelectionItemPatternId)
            found.QueryInterface(constants.IUIAutomationSelectionItemPattern).Select()
        finally:
            pattern.Collapse()


@lru_cache(maxsize=1)
def _automation():
    from pywinauto.uia_defines import IUIA
    shared = IUIA()
    return shared.iuia, shared.UIA_dll


@lru_cache(maxsize=1)
def _kinds() -> dict[int, str]:
    _, constants = _automation()
    return {getattr(constants, name): name[4:-13] for name in dir(constants)
            if name.startswith("UIA_") and name.endswith("ControlTypeId")}


_PATTERNS = ("Invoke", "Toggle", "SelectionItem", "ExpandCollapse", "Value", "Text",
             "LegacyIAccessible")
_PROPERTIES = ("AutomationId", "Name", "ControlType", "IsEnabled", "IsPassword",
               "BoundingRectangle", "IsKeyboardFocusable", "ClassName", "NativeWindowHandle",
               "ValueValue", "ValueIsReadOnly", "ToggleToggleState", "SelectionItemIsSelected",
               "ExpandCollapseExpandCollapseState", "LegacyIAccessibleDefaultAction", "AriaProperties",
               *(f"Is{name}PatternAvailable" for name in _PATTERNS))


def _document_text(native) -> str | None:
    """The words in a page of text. None when they are for reading only."""
    _, constants = _automation()
    pattern = native.GetCurrentPattern(constants.UIA_TextPatternId)
    whole = pattern.QueryInterface(constants.IUIAutomationTextPattern).DocumentRange
    read_only = whole.GetAttributeValue(constants.UIA_IsReadOnlyAttributeId)
    if read_only is True:
        return None
    return whole.GetText(MAX_CHARACTERS)


def _takes_many_lines(row: dict) -> bool:
    """Notepad and many programs call a whole page of text an ordinary field."""
    if "multiline=true" in str(row["AriaProperties"] or "").casefold():
        return True
    hwnd = int(row["NativeWindowHandle"] or 0)
    if not hwnd or not _EDIT_CLASS.match(str(row["ClassName"] or "")):
        return False
    style = ctypes.windll.user32.GetWindowLongW(wintypes.HWND(hwnd), -16)
    return bool(style & 0x0004)  # ES_MULTILINE


def controls(hwnd: int) -> list[Control]:
    api, constants = _automation()
    request = api.CreateCacheRequest()
    ids = {name: getattr(constants, f"UIA_{name}PropertyId") for name in _PROPERTIES}
    for identifier in ids.values():
        request.AddProperty(identifier)
    found = api.ElementFromHandle(hwnd).FindAllBuildCache(4, api.ControlViewCondition, request)
    rows = []
    for index in range(min(found.Length, MAX_CONTROLS)):
        native = found.GetElement(index)
        try:
            row = {name: native.GetCachedPropertyValue(identifier)
                   for name, identifier in ids.items()}
        except Exception:
            continue  # the control went away while Windows was answering
        kind = _kinds().get(row["ControlType"], "Custom")
        rows.append((native, kind, row))
    keys = identities((str(row["AutomationId"] or ""), kind, str(row["Name"] or "").strip())
                      for _, kind, row in rows)
    result = []
    for key, (native, kind, row) in zip(keys, rows):
        if not key:
            continue
        patterns = frozenset(name for name in _PATTERNS if row[f"Is{name}PatternAvailable"] is True)
        password = row["IsPassword"] is True
        name = str(row["Name"] or "").strip()
        value: str | None = None
        editable = False
        if not password:
            if "Value" in patterns:
                value = str(row["ValueValue"] or "")
                editable = (kind in _TEXT_KINDS and row["ValueIsReadOnly"] is False)
            if kind in {"Edit", "Document"} and "Text" in patterns and not editable and (
                    "Value" not in patterns or (kind == "Document" and row["NativeWindowHandle"])):
                try:
                    written = _document_text(native)
                except Exception:
                    written = None
                if written is not None:
                    value, editable = written, True
            if kind == "Text" and not value:
                value = name
        state = None
        if "Toggle" in patterns:
            state = {0: "off", 1: "on"}.get(row["ToggleToggleState"], "partly on")
        elif "SelectionItem" in patterns and row["SelectionItemIsSelected"] is True:
            state = "selected"
        elif "ExpandCollapse" in patterns:
            state = {0: "closed", 1: "open"}.get(row["ExpandCollapseExpandCollapseState"])
        default = str(row["LegacyIAccessibleDefaultAction"] or "").casefold()
        clickable = bool(patterns & {"Invoke", "Toggle", "SelectionItem", "ExpandCollapse"}
                         or default not in _NO_DEFAULT_ACTION)
        bounds = None
        rectangle = row["BoundingRectangle"]
        if isinstance(rectangle, (tuple, list)) and len(rectangle) == 4:
            left, top, width, height = rectangle
            if all(abs(number) < 1e7 for number in rectangle):
                bounds = (int(left), int(top), int(left + width), int(top + height))
        element = UIElement(
            automation_id=key, name=name, control_type=kind,
            value=None if value is None else value[:MAX_CHARACTERS],
            enabled=row["IsEnabled"] is True, is_password=password, bounds=bounds,
            editable=editable, clickable=clickable, state=state,
            multiline=kind == "Document" or (kind == "Edit" and _takes_many_lines(row)))
        result.append(Control(native, element, kind, str(row["ClassName"] or ""),
                              int(row["NativeWindowHandle"] or 0), patterns))
    return result
