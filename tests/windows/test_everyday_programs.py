"""Whole routes on real Windows programs: Notepad, a browser, classic and modern windows.

The answers of the model are written here, so a failure is about Windows and not about
the model. Everything after the answer is the shipped code: list, plan, approval,
input and check.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

from piko.contracts import AccessProfile, Grant, SessionState
from piko.memory import LocalMemory
from piko.ollama import OllamaProvider
from piko.orchestrator import Agent
from piko.permissions import PermissionManager

pytestmark = pytest.mark.skipif(
    sys.platform != "win32" or os.environ.get("PIKO_GUI_SMOKE") != "1",
    reason="Requires explicit real Windows GUI smoke-test environment",
)

ROOT = Path(__file__).resolve().parents[2]


class Written:
    """Stands in for Ollama and gives one prepared answer after the other."""

    def __init__(self, answers):
        self.answers = [json.dumps({"summary": "Do it.", "steps": steps, "finished": finished})
                        for steps, finished in answers]

    async def post(self, path, json):
        answer = self.answers.pop(0)

        class Reply:
            status_code = 200

            def raise_for_status(self):
                return None

            def json(self):
                return {"message": {"content": answer}}
        return Reply()

    async def aclose(self):
        return None


class Program:
    """A program started for one test, driven the way the app drives it."""

    def __init__(self, tmp_path, command, title):
        from piko.windows import WindowsDesktop

        self.desktop = WindowsDesktop()
        known = {w["window_handle"] for w in self.desktop.list_windows()}
        self.process = subprocess.Popen(command)
        self.memory = LocalMemory(tmp_path / "piko.db")
        self.window = None
        deadline = time.monotonic() + 40
        while self.window is None and time.monotonic() < deadline:
            time.sleep(0.4)
            self.window = next((w for w in self.desktop.list_windows()
                                if w["window_handle"] not in known and title in w["title"]), None)
        assert self.window, f"No window called {title!r}: {self.desktop.list_windows()}"
        time.sleep(1)

    def controls(self):
        seen = self.desktop.observe_window(self.window["window_handle"], self.window["executable"])
        return {e.automation_id: e for e in seen.elements}

    def named(self, name):
        found = sorted((e for e in self.controls().values() if e.name == name),
                       key=lambda e: not e.editable)
        assert found, [(e.control_type, e.name, e.automation_id) for e in self.controls().values()]
        return found[0]

    def run(self, *answers, goal="Do it"):
        async def whole():
            provider = OllamaProvider("written")
            await provider.client.aclose()
            provider.client = Written(answers)
            permissions = PermissionManager()
            agent = Agent(self.desktop, provider, self.memory, permissions)
            session = agent.create(
                goal, self.window["executable"],
                target_window_handle=self.window["window_handle"],
                target_process_id=self.window["process_id"],
                target_process_started_at=self.window["process_started_at"],
                allow_activate=True)
            permissions.grant(Grant(executable=session.app_executable, session_id=session.id,
                                    profile=AccessProfile.LIMITED))
            session = await agent.prepare(session.id)
            for _ in answers:
                assert session.state == SessionState.WAITING_FOR_USER, session.error
                session = await agent.run(session.id, expected_revision=session.route_revision)
            return session
        return asyncio.run(whole())

    def close(self):
        self.memory.close()
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(self.window["process_id"])]
                       if self.window else ["taskkill", "/F", "/T", "/PID", str(self.process.pid)],
                       capture_output=True, check=False)


@pytest.fixture
def program(tmp_path):
    started = []

    def start(command, title):
        started.append(Program(tmp_path, command, title))
        return started[-1]
    yield start
    for item in started:
        item.close()


def bench(kind, title):
    return ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-STA", "-File",
            str(ROOT / "examples/controls.ps1"), "-Title", title, "-Kind", kind]


def done(session):
    assert session.state == SessionState.COMPLETED, session.error


def click(name):
    return {"do": "click", "on": name}


def write(name, text):
    return {"do": "type", "on": name, "text": text}


def test_notepad_writes_after_what_is_there_and_saves(program, tmp_path):
    note = tmp_path / "piko note.txt"
    note.write_text("First line\n", encoding="utf-8")
    notepad = program(["notepad.exe", str(note)], "piko note")
    area = next(e for e in notepad.controls().values() if e.editable)
    assert area.multiline and "First line" in area.value
    done(notepad.run(([write(area.name, "Perché no? Città, 10 €")], True)))
    done(notepad.run(([{"do": "press", "key": "ctrl+s"}], True)))
    saved = note.read_text(encoding="utf-8")
    assert saved.splitlines()[0] == "First line" and saved.rstrip().endswith("Perché no? Città, 10 €")


def test_classic_window(program):
    window = program(bench("classic", "Piko Classic"), "Piko Classic")
    done(window.run(([write("Notes", "Second line"), write("Lines", "One\nTwo"),
                      click("Agree"), write("Colour", "Honey")], True)))
    now = window.controls()
    assert now["Notes"].value.split() == "First line Second line".split()
    assert now["Lines"].value.split() == ["One", "Two"]
    assert now["Agree"].state == "on" and now["Status"].name == "Agreed: True"
    done(window.run(([click("Remove (2)")], True), goal="Remove row 2"))
    assert window.controls()["Status"].name == "Removed row 2"


def test_dialog_that_opens_on_the_way_and_a_button_that_does_nothing(program):
    window = program(bench("classic", "Piko Dialog"), "Piko Dialog")
    done(window.run(([click("Ask me")], False), ([click("Yes")], True)))
    assert window.controls()["Status"].name == "Answer: Yes"
    stopped = window.run(([click("Nothing")], True))
    assert stopped.state == SessionState.FAILED
    assert "nothing I can read in the window changed" in stopped.error


def test_modern_window(program):
    window = program(bench("modern", "Piko Modern"), "Piko Modern")
    done(window.run(([write("Search", "honey"), {"do": "press", "key": "enter"},
                      write("Notes", "Line one\nLine two"), click("Agree"), click("Second"),
                      click("Count"), click("Count")], True)))
    now = window.controls()
    assert now["Status"].name == "Counted 2" and now["Agree"].state == "on"
    assert now["Notes"].value.split() == "Line one Line two".split()
    done(window.run(([click("File")], False), ([click("Mark as read")], True)))
    assert window.controls()["Status"].name == "Marked as read"


def edge():
    for root in ("ProgramFiles(x86)", "ProgramFiles"):
        path = Path(os.environ.get(root, "")) / "Microsoft/Edge/Application/msedge.exe"
        if path.is_file():
            return str(path)
    return shutil.which("msedge")


def test_a_page_in_the_browser(program, tmp_path):
    page = tmp_path / "page.html"
    page.write_text("""<!doctype html><title>Piko page</title><h1>Shop</h1>
      <label>Product <input id=q></label>
      <label>Note <textarea>Leave it here</textarea></label>
      <label><input type=checkbox id=fast> Fast delivery</label>
      <button onclick="out.textContent='You ordered '+q.value+(fast.checked?' fast':'')">Order</button>
      <a href="#more" onclick="document.title='Piko more'">More</a><p id=out role=status>Nothing yet</p>""",
                    encoding="utf-8")
    browser = program([edge(), f"--user-data-dir={tmp_path / 'profile'}", "--no-first-run",
                       "--no-default-browser-check", "--disable-sync", "--new-window",
                       page.as_uri()], "Piko page")
    for _ in range(40):  # the browser describes its page only after it is first asked
        if any(e.name == "Order" for e in browser.controls().values()):
            break
        time.sleep(0.5)
    assert browser.named("Product").editable and browser.named("Note").multiline
    done(browser.run(([write("Product", "honey"), write("Note", "Ring twice"),
                       click("Fast delivery"), click("Order")], True)))
    assert browser.named("Note").value.split() == "Leave it here Ring twice".split()
    assert any("You ordered honey fast" in (e.name or "") for e in browser.controls().values())
    done(browser.run(([click("More")], True)))
