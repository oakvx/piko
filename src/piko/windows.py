"""Windows desktop bridge: semantic UIA targeting, screenshot capture, and safe inputs.

Import lazily. Linux can test the orchestration without pretending to run UI automation.
"""
from __future__ import annotations

import ctypes
import os
import sys
import threading
import time
from ctypes import wintypes

from piko.contracts import Action, ActionKind, Observation, UIElement
from piko.input_guard import OwnedKeyboard
from piko.planning import is_editable




def _user32():
    """Declare 64-bit-safe HWND signatures; ctypes defaults truncate pointers."""
    api = ctypes.windll.user32
    api.GetForegroundWindow.restype = wintypes.HWND
    api.WindowFromPoint.argtypes = [wintypes.POINT]
    api.WindowFromPoint.restype = wintypes.HWND
    api.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
    api.GetAncestor.restype = wintypes.HWND
    api.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
    api.GetWindow.restype = wintypes.HWND
    api.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    api.GetWindowThreadProcessId.restype = wintypes.DWORD
    api.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    api.GetWindowRect.restype = wintypes.BOOL
    api.IsWindowVisible.argtypes = [wintypes.HWND]
    api.IsWindowVisible.restype = wintypes.BOOL
    api.IsIconic.argtypes = [wintypes.HWND]
    api.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    api.SetForegroundWindow.argtypes = [wintypes.HWND]
    api.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
    api.IsWindow.argtypes = [wintypes.HWND]
    api.IsWindow.restype = wintypes.BOOL
    api.GetLastActivePopup.argtypes = [wintypes.HWND]
    api.GetLastActivePopup.restype = wintypes.HWND
    return api

class DesktopUnavailable(RuntimeError):
    pass


# Parts of Windows and of Piko that have a window but are not programs to work in.
NOT_PROGRAMS = frozenset({"piko.exe", "piko-agent.exe", "textinputhost.exe",
                          "shellexperiencehost.exe", "searchhost.exe", "startmenuexperiencehost.exe",
                          "lockapp.exe"})


class _KeyboardInput(ctypes.Structure):
    """INPUT for x64: a union that starts at 8 bytes and is as long as its mouse form."""
    _fields_ = [("type", ctypes.c_uint32), ("_align", ctypes.c_uint32),
                ("wVk", ctypes.c_uint16), ("wScan", ctypes.c_uint16),
                ("dwFlags", ctypes.c_uint32), ("time", ctypes.c_uint32), ("_gap", ctypes.c_uint32),
                ("dwExtraInfo", ctypes.c_uint64), ("_rest", ctypes.c_uint8 * 8)]


def _send_unicode(unit: int) -> None:
    events = (_KeyboardInput * 2)(*(
        _KeyboardInput(type=1, wVk=0, wScan=unit, dwFlags=0x0004 | up) for up in (0, 0x0002)))
    if ctypes.windll.user32.SendInput(2, events, ctypes.sizeof(_KeyboardInput)) != 2:
        raise DesktopUnavailable("Windows refused the typed text")


class WindowsDesktop:
    def __init__(self) -> None:
        if sys.platform != "win32":
            raise DesktopUnavailable("Windows desktop automation requires Windows 10/11")
        try:
            import mss  # noqa: F401
            import psutil  # noqa: F401
            import pywinauto  # noqa: F401
        except ImportError as exc:
            raise DesktopUnavailable("Install with: pip install -e '.[windows]'") from exc
        # Correct pixel coordinates on per-monitor DPI configurations where supported.
        try:
            ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except (AttributeError, OSError):
            pass
        # Create the shared automation client here, on the thread that lives longest.
        from piko.uia import _automation
        _automation()
        self._keyboard = OwnedKeyboard(
            self._inject_key,
            lambda key: bool(ctypes.windll.user32.GetAsyncKeyState(key) & 0x8000),
        )
        self._input_stopped = threading.Event()
        # COM/UIA calls are not safely interruptible. Never re-arm a new
        # session, or overlap a second native action, while one is in flight.
        # The emergency stop does not acquire this lock and remains responsive.
        self._native_dispatch_lock = threading.Lock()

    @staticmethod
    def _inject_key(key: int, down: bool) -> None:
        # keybd_event is supported on Windows 10/11. Only keys owned by
        # this agent are released; never synthesize a keyup for user-held keys.
        scan = ctypes.windll.user32.MapVirtualKeyW(key, 0)
        ctypes.windll.user32.keybd_event(key, scan, 0 if down else 0x0002, 0)

    def _type_characters(self, text: str, expected: Observation) -> None:
        """Type into the focused reviewed text area, one character at a time.

        Characters are sent as text, not as key positions, so the keyboard layout
        does not matter. The window is checked before each one.
        """
        user32 = ctypes.windll.user32
        checked = None
        for index, character in enumerate(text):
            self._assert_input_not_stopped()
            front = self._foreground_hwnd()
            if index % 20 == 0 or front != checked:
                self._assert_active(expected)
                checked = front
            if any(user32.GetAsyncKeyState(key) & 0x8000 for key in (0x10, 0x11, 0x12, 0x5B, 0x5C)):
                raise DesktopUnavailable("You are holding Shift, Ctrl, Alt or Windows; I stopped typing")
            if character == "\n":
                self._inject_key(0x0D, True)
                self._inject_key(0x0D, False)
            else:
                units = character.encode("utf-16-le")
                for offset in range(0, len(units), 2):
                    _send_unicode(int.from_bytes(units[offset:offset + 2], "little"))
            time.sleep(0.004)

    def begin_session(self) -> None:
        if not self._native_dispatch_lock.acquire(blocking=False):
            raise DesktopUnavailable("A previous native UIA action is still running")
        try:
            self._keyboard.begin_session()
            self._input_stopped.clear()
        finally:
            self._native_dispatch_lock.release()

    def _assert_input_not_stopped(self) -> None:
        signal = getattr(self, "_input_stopped", None)
        if signal is not None and signal.is_set():
            raise DesktopUnavailable("Emergency stop is active; refusing native input")

    def _foreground(self) -> tuple[int, int, str, str]:
        import psutil
        user32 = _user32()
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            raise DesktopUnavailable("No active desktop window")
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        title_buf = ctypes.create_unicode_buffer(1024)
        user32.GetWindowTextW(hwnd, title_buf, 1024)
        try:
            executable = os.path.basename(psutil.Process(pid.value).exe()).casefold()
        except (psutil.NoSuchProcess, psutil.AccessDenied) as exc:
            raise DesktopUnavailable("Cannot inspect active window process") from exc
        return hwnd, pid.value, executable, title_buf.value

    @staticmethod
    def _process_started_at(pid: int) -> float:
        """Read process creation time, not just PID (which Windows can reuse)."""
        import psutil

        try:
            return float(psutil.Process(pid).create_time())
        except (psutil.NoSuchProcess, psutil.AccessDenied) as exc:
            raise DesktopUnavailable("Cannot verify active process identity") from exc

    def list_windows(self, executable: str | None = None) -> list[dict]:
        """Enumerate ordinary top-level task windows; executable is optional.

        Window metadata never grants input rights. The user must still pick
        one exact HWND/PID/process lifetime and approve the resulting route.
        """
        import psutil
        from piko.app_catalog import display_name

        requested = executable.casefold() if executable else None
        if requested is not None and (
            not requested.endswith(".exe") or requested != os.path.basename(requested)
        ):
            raise DesktopUnavailable("Executable must be a basename")
        user32 = _user32()
        cloaked = wintypes.DWORD()
        handles: list[int] = []
        callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        @callback_type
        def collect(hwnd, _lparam):
            # EnumWindows already yields top-level windows. Owned WinForms
            # windows are valid visible targets, not child controls.
            # Windows keeps invisible twins of store apps, and tool windows such as
            # the taskbar. Nobody can pick those.
            cloaked.value = 0
            ctypes.windll.dwmapi.DwmGetWindowAttribute(
                wintypes.HWND(hwnd), 14, ctypes.byref(cloaked), ctypes.sizeof(cloaked))
            tool = user32.GetWindowLongW(hwnd, -20) & 0x00000080
            if user32.IsWindowVisible(hwnd) and not cloaked.value and not tool:
                handles.append(int(hwnd))
            return True

        if not user32.EnumWindows(collect, 0):
            raise DesktopUnavailable("Unable to enumerate desktop windows")
        result: list[dict] = []
        foreground_hwnd = self._foreground_hwnd()
        for hwnd in handles:
            title = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(hwnd, title, len(title))
            bounds = wintypes.RECT()
            if not user32.GetWindowRect(hwnd, ctypes.byref(bounds)):
                continue
            if bounds.right - bounds.left < 120 or bounds.bottom - bounds.top < 80:
                continue
            pid = wintypes.DWORD(0)
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            try:
                proc = psutil.Process(pid.value)
                name = os.path.basename(proc.exe()).casefold()
                if requested is not None and name != requested:
                    continue
                started = float(proc.create_time())
            except (psutil.NoSuchProcess, psutil.AccessDenied, OSError):
                continue
            if name in NOT_PROGRAMS or title.value == "Program Manager":
                continue
            result.append({"window_handle": hwnd, "process_id": pid.value,
                           "process_started_at": started, "executable": name,
                           # Store apps all run inside the same host program.
                           "display_name": (title.value[:70] if name == "applicationframehost.exe"
                                            and title.value else display_name(name)),
                           "is_foreground": hwnd == foreground_hwnd,
                           "title": (title.value[:240] or "(untitled window)")})
        return result[:(80 if requested else 160)]

    @staticmethod
    def _foreground_hwnd() -> int:
        return int(_user32().GetForegroundWindow() or 0)

    def window_at(self, x: int, y: int) -> dict | None:
        """Resolve a physical pointer click to one enumerated task window."""
        user32 = _user32()
        hwnd = user32.WindowFromPoint(wintypes.POINT(int(x), int(y)))
        if not hwnd:
            return None
        top = int(user32.GetAncestor(hwnd, 2) or hwnd)  # GA_ROOT
        return next((item for item in self.list_windows()
                     if item["window_handle"] == top), None)

    def _assert_window(self, hwnd: int, executable: str,
                       process_id: int | None = None,
                       started_at: float | None = None) -> dict:
        """Revalidate HWND, process and process lifetime without changing focus."""
        user32 = _user32()
        if not hwnd or not user32.IsWindow(hwnd) or not user32.IsWindowVisible(hwnd):
            raise DesktopUnavailable("Selected application window is no longer available")
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        import psutil
        try:
            proc = psutil.Process(pid.value)
            actual_name = os.path.basename(proc.exe()).casefold()
            actual_start = float(proc.create_time())
        except (psutil.NoSuchProcess, psutil.AccessDenied, OSError) as exc:
            raise DesktopUnavailable("Selected application process cannot be verified") from exc
        if actual_name != executable.casefold() or (process_id is not None and pid.value != process_id):
            raise DesktopUnavailable("Selected window changed process; operation refused")
        if started_at is not None and actual_start != started_at:
            raise DesktopUnavailable("Selected window PID was reused; operation refused")
        title = ctypes.create_unicode_buffer(1024)
        user32.GetWindowTextW(hwnd, title, len(title))
        return {"pid": pid.value, "started": actual_start, "title": title.value,
                "executable": actual_name}

    def is_window_foreground(self, hwnd: int) -> bool:
        """Read-only check used by live coaching before any frame capture."""
        current = self._foreground()[0]
        return current == hwnd or self._is_owned_by(current, hwnd)

    def observe_window(self, hwnd: int, executable: str,
                       include_image: bool = False,
                       expected: Observation | None = None,
                       window_pixels_only: bool = False) -> Observation:
        """Observe authorized window via UIA even while Piko is foreground.

        Pixels are captured only if this exact window is foreground. Never
        pretend a stale/occluded screenshot is a valid fresh observation.
        """
        identity = self._assert_window(
            hwnd, executable,
            expected.process_id if expected is not None else None,
            expected.process_started_at if expected is not None else None,
        )
        foreground = self._foreground()[0] == hwnd
        if include_image and foreground and not window_pixels_only:
            # Workfield may use the pre-existing foreground screenshot route.
            # Coach requests HWND-only pixels to avoid overlay contamination.
            observed = self.observe(include_image=True)
            if observed.window_handle != hwnd or observed.process_id != identity["pid"]:
                raise DesktopUnavailable("Authorized window changed during capture")
            return observed
        elements = self._elements(hwnd)
        refreshed = self._assert_window(
            hwnd, executable, identity["pid"], identity["started"],
        )
        if any(e.is_password for e in elements):
            raise DesktopUnavailable("Sensitive password field detected; observation blocked")
        image_base64 = None
        capture_bounds = None
        if include_image and not ctypes.windll.user32.IsIconic(hwnd):
            # Unlike a desktop rectangle, this cannot grab an unrelated foreground app.
            # Some GPU, DRM and minimized windows return blank/inaccessible
            # pixels: fail softly to semantic UIA, never hallucinate a frame.
            from piko.pixels import is_blank, png_base64, window_rgb
            bounds = wintypes.RECT()
            if ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(bounds)):
                width = bounds.right - bounds.left
                height = bounds.bottom - bounds.top
                if 2 <= width <= 8192 and 2 <= height <= 8192:
                    try:
                        picture = window_rgb(hwnd, width, height)
                        self._assert_window(
                            hwnd, executable, identity["pid"], identity["started"])
                        if picture is not None and not is_blank(picture):
                            image_base64 = png_base64(picture, (width, height))
                            capture_bounds = (bounds.left, bounds.top, width, height)
                    except (OSError, ValueError, RuntimeError):
                        # Target capture unavailable; do not fall back to grabbing
                        # whatever different window happens to be foreground.
                        pass
        self._assert_window(hwnd, executable, identity["pid"], identity["started"])
        return Observation(window_title=refreshed["title"], executable=executable.casefold(),
                           process_id=identity["pid"], window_handle=hwnd,
                           process_started_at=identity["started"], elements=elements,
                           image_base64=image_base64, capture_bounds=capture_bounds)

    def activate_window(self, expected: Observation) -> None:
        """Foreground *only* the already reviewed HWND before approved input."""
        self._assert_input_not_stopped()
        if not expected.window_handle:
            raise DesktopUnavailable("No reviewed Windows target to activate")
        self._assert_window(expected.window_handle, expected.executable,
                            expected.process_id, expected.process_started_at)
        # A dialog that is already open keeps the front: its buttons ignore a click
        # while the window underneath is the active one.
        if self.is_window_foreground(expected.window_handle):
            return
        user32 = _user32()
        if user32.IsIconic(expected.window_handle):
            user32.ShowWindow(expected.window_handle, 9)  # SW_RESTORE
        dialog = int(user32.GetLastActivePopup(expected.window_handle) or 0)
        user32.SetForegroundWindow(
            dialog if dialog and self._is_owned_by(dialog, expected.window_handle)
            and user32.IsWindowVisible(dialog) else expected.window_handle)
        try:
            # Windows changes the front window a moment after it accepts the request.
            for attempt in range(20):
                try:
                    self._assert_active(expected)
                    break
                except DesktopUnavailable:
                    if attempt == 19:
                        raise
                    time.sleep(0.1)
        except DesktopUnavailable as exc:
            raise DesktopUnavailable(
                "Windows did not allow focusing the reviewed application. "
                "Select its window manually and retry; no input was sent."
            ) from exc

    def _elements(self, hwnd: int) -> list[UIElement]:
        from piko.uia import controls
        try:
            return [control.element for control in controls(hwnd)]
        except Exception as exc:
            raise DesktopUnavailable(f"Windows UI Automation unavailable ({type(exc).__name__})") from exc

    def observe(self, include_image: bool = False,
                expected: Observation | None = None) -> Observation:
        # A Teach capture must be scoped BEFORE requesting pixels, not merely
        # discarded after accidentally observing a second foreground window.
        if expected is not None:
            self._assert_active(expected)
        hwnd, pid, executable, title = self._foreground()
        if expected is not None:
            self._assert_active(expected)
        started_at = self._process_started_at(pid)
        identity = Observation(window_title=title, executable=executable,
                               process_id=pid, window_handle=hwnd,
                               process_started_at=started_at, elements=[])
        elements = self._elements(hwnd)
        # UIA enumeration can block and the user can switch windows meanwhile.
        self._assert_active(identity)
        if expected is not None:
            self._assert_active(expected)
        image_base64 = None
        capture_bounds = None
        if include_image:
            # Do not capture any window containing UIA password fields.
            if any(el.is_password for el in elements):
                raise DesktopUnavailable("Capture blocked: window contains a password field")
            import mss
            from piko.pixels import png_base64
            self._assert_active(identity)
            bounds = wintypes.RECT()
            if not ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(bounds)):
                raise DesktopUnavailable("Could not determine window bounds")
            rect = {"left": bounds.left, "top": bounds.top,
                    "width": bounds.right - bounds.left,
                    "height": bounds.bottom - bounds.top}
            if rect["width"] < 2 or rect["height"] < 2:
                raise DesktopUnavailable("Active window is minimized or inaccessible")
            capture_bounds = (rect["left"], rect["top"], rect["width"], rect["height"])
            with mss.mss() as capture:
                shot = capture.grab(rect)
            # Never return/store pixels if another application came to front
            # during a window-bounds or screenshot operation.
            self._assert_active(identity)
            image_base64 = png_base64(shot.rgb, tuple(shot.size))
        self._assert_active(identity)
        if expected is not None:
            self._assert_active(expected)
        return Observation(window_title=title, executable=executable, process_id=pid,
                           window_handle=hwnd, process_started_at=started_at,
                           elements=elements, image_base64=image_base64,
                           capture_bounds=capture_bounds)

    def observe_scoped(self, approved: Observation,
                       include_image: bool = False) -> Observation:
        """Refuse changed foreground identity before acquiring any pixels."""
        if not approved.window_handle:
            raise DesktopUnavailable("Scoped capture requires an authorized HWND")
        return self.observe(include_image=include_image, expected=approved)

    def _target(self, automation_id: str, hwnd: int):
        """Find the reviewed control again, right before it is used."""
        from piko.uia import controls
        try:
            matches = [control for control in controls(hwnd)
                       if control.element.automation_id == automation_id]
        except Exception as exc:
            raise DesktopUnavailable(f"Windows UI Automation unavailable ({type(exc).__name__})") from exc
        if len(matches) != 1:
            raise DesktopUnavailable(f"UIA target not uniquely resolved ({len(matches)} matches)")
        if matches[0].element.is_password:
            raise DesktopUnavailable("UIA target is a password control")
        return matches[0]

    @staticmethod
    def _is_owned_by(hwnd: int, owner: int) -> bool:
        """A dialog that belongs to the reviewed window is part of that window."""
        return sys.platform == "win32" and int(_user32().GetAncestor(hwnd, 3) or 0) == owner

    def _assert_active(self, expected: Observation) -> int:
        hwnd, pid, executable, _ = self._foreground()
        if (
            not expected.window_handle
            or pid != expected.process_id
            or executable.casefold() != expected.executable.casefold()
            or (hwnd != expected.window_handle
                and not self._is_owned_by(hwnd, expected.window_handle))
        ):
            raise DesktopUnavailable("Foreground window or process changed; refusing input")
        if (expected.process_started_at is not None
                and self._process_started_at(pid) != expected.process_started_at):
            raise DesktopUnavailable("Foreground PID was reused; refusing input")
        return expected.window_handle

    def execute(self, action: Action) -> None:
        # Never let unbound callers dispatch native desktop input.
        raise DesktopUnavailable("A fresh, authorized window observation is required")

    def execute_observed(self, action: Action, expected: Observation) -> None:
        # Refuse concurrent input rather than queue an operation behind a
        # potentially hung UIA call. A cancelled worker can never be replaced
        # until its native dispatch has actually returned.
        if not self._native_dispatch_lock.acquire(blocking=False):
            raise DesktopUnavailable("A previous native UIA action is still running")
        try:
            self._execute_observed_locked(action, expected)
        finally:
            self._native_dispatch_lock.release()

    def _execute_observed_locked(self, action: Action, expected: Observation) -> None:
        self._assert_input_not_stopped()
        hwnd = self._assert_active(expected)
        if any(el.is_password for el in expected.elements):
            raise DesktopUnavailable("Refusing input: password control observed")
        if action.kind in {ActionKind.CLICK, ActionKind.SET_TEXT}:
            target = self._target(action.automation_id, hwnd)
            if not target.is_enabled():
                raise DesktopUnavailable("UIA target is disabled")
            self._assert_active(expected)
            # Target lookup may hang in COM; stop requests must survive until
            # it returns and prevent invoking the now-unwanted action.
            self._assert_input_not_stopped()
            if action.kind == ActionKind.CLICK:
                # Pressing the control itself avoids an unbound pointer click after a
                # foreground switch. A control that cannot be pressed is refused.
                # COM capability/properties may themselves block; re-check
                # authorization and cancellation directly before native input.
                self._assert_active(expected)
                self._assert_input_not_stopped()
                try:
                    target.invoke()
                except DesktopUnavailable:
                    raise
                except Exception as exc:
                    raise DesktopUnavailable(
                        f"The program refused the click ({type(exc).__name__})") from exc
            else:
                if not is_editable(target.element) and target.kind != "ComboBox":
                    raise DesktopUnavailable("Refusing text input into a control that takes no text")
                self._assert_active(expected)
                self._assert_input_not_stopped()
                try:
                    target.write(action.text or "", action.mode == "append",
                                 lambda text: self._type_characters(text, expected))
                except DesktopUnavailable:
                    raise
                except Exception as exc:
                    raise DesktopUnavailable(
                        f"The program refused the text ({type(exc).__name__})") from exc
        elif action.kind == ActionKind.HOTKEY:
            # PermissionManager checked the exact allowlist before dispatch.
            codes = {"ctrl": 0x11, "tab": 0x09, "escape": 0x1B,
                     "enter": 0x0D, "a": 0x41, "c": 0x43, "f": 0x46, "s": 0x53,
                     "t": 0x54, "v": 0x56, "w": 0x57, "z": 0x5A}
            if action.automation_id:
                # Enter belongs to the field that was just filled, not to whatever
                # has the focus now.
                target = self._target(action.automation_id, hwnd)
                self._assert_active(expected)
                self._assert_input_not_stopped()
                try:
                    target.focus()
                except Exception as exc:
                    raise DesktopUnavailable("The field did not take the keyboard") from exc
            keys = tuple(codes[key.casefold()] for key in action.keys)
            def check_target() -> None:
                self._assert_active(expected)
                self._assert_input_not_stopped()

            self._keyboard.chord(keys, check_target)
        elif action.kind == ActionKind.WAIT:
            return
        else:
            raise DesktopUnavailable(f"Unsupported action {action.kind}")

    def start_teach_events(self, executable: str, window_handle: int,
                           callback) -> callable:
        """Listen only during opt-in recording; never store typed characters.

        Pynput hooks receive OS events, but forward only structural events while
        the *same* authorized HWND/PID is foreground and no password UIA element
        is present. Credentials and key contents are never forwarded.
        """
        from pynput import keyboard, mouse

        hwnd, pid, active_exe, _ = self._foreground()
        if not window_handle or hwnd != window_handle or active_exe != executable.casefold():
            raise DesktopUnavailable("Teach capture requires the approved foreground HWND")
        process_created_at = self._process_started_at(pid)

        def allowed() -> bool:
            try:
                current_hwnd, current_pid, current_exe, _ = self._foreground()
                return (
                    current_hwnd == hwnd and current_pid == pid
                    and current_exe == executable.casefold()
                    and self._process_started_at(pid) == process_created_at
                    and not any(el.is_password for el in self._elements(hwnd))
                )
            except Exception:
                return False

        def on_click(x, y, button, pressed):
            if pressed and allowed():
                callback({"type": "input.mouse_click", "x": int(x), "y": int(y),
                          "button": getattr(button, "name", "unknown")})

        def on_scroll(x, y, dx, dy):
            if allowed():
                callback({"type": "input.mouse_scroll", "x": int(x), "y": int(y),
                          "dx": int(dx), "dy": int(dy)})

        allowed_keys = {
            keyboard.Key.tab: "tab",
            keyboard.Key.enter: "enter",
            keyboard.Key.esc: "escape",
            keyboard.Key.backspace: "backspace",
        }

        def on_press(key):
            # No alphanumeric keypresses, password values or clipboard data.
            label = allowed_keys.get(key)
            if label is not None and allowed():
                callback({"type": "input.special_key", "key": label})

        mouse_listener = mouse.Listener(on_click=on_click, on_scroll=on_scroll)
        keyboard_listener = keyboard.Listener(on_press=on_press)
        mouse_listener.start()
        try:
            keyboard_listener.start()
        except Exception:
            mouse_listener.stop()
            raise

        def stop() -> None:
            mouse_listener.stop()
            keyboard_listener.stop()

        return stop

    def emergency_release(self) -> None:
        # Stop every later dispatch after a hung UIA lookup eventually returns.
        # This cannot interrupt an invocation already inside a native COM call.
        self._input_stopped.set()
        # Never release inputs belonging to another program or the human user.
        self._keyboard.release_all()
