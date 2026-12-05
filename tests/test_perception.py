"""OCR must be optional, window scoped and advisory only."""
import base64
import subprocess
import pytest

from piko.contracts import Observation, UIElement
from piko.perception import OcrReader


IMAGE = base64.b64encode(b"\\x89PNG\\r\\n\\x1a\\n" + b"0" * 24).decode()


def observed(image=IMAGE, password=False):
    return Observation(window_title="Approved", executable="demo.exe", process_id=12,
                       image_base64=image, elements=[
                           UIElement(automation_id="Save", is_password=password)])


def test_ocr_graceful_missing_engine():
    assert OcrReader(binary="").read(observed()) is None


def test_ocr_refuses_secret_fields_and_invalid_data():
    calls = []
    def execute(*args, **kwargs):
        calls.append(True)
        return subprocess.CompletedProcess(args, 0, stdout=b"Hello")
    reader = OcrReader(binary="tesseract", runner=execute)
    assert reader.read(observed(password=True)) is None
    assert reader.read(observed(image="invalid%%%%")) is None
    assert reader.read(observed(image=base64.b64encode(b"arbitrary").decode())) is None
    assert calls == []


def test_ocr_is_bounded_transient_and_no_shell():
    args_seen = []
    def execute(args, **kw):
        args_seen.append((args, kw))
        return subprocess.CompletedProcess(args, 0, stdout=b" A     B \\n" + b"word " * 400)
    reader = OcrReader(binary="tesseract", runner=execute)
    result = reader.read(observed())
    assert result.startswith("A B")
    assert len(result) <= 1000
    assert args_seen[0][0] == ["tesseract", "stdin", "stdout", "--psm", "11"]
    assert args_seen[0][1]["timeout"] == 4
    assert args_seen[0][1]["input"].startswith(b"\\x89PNG")
    assert "shell" not in args_seen[0][1]


@pytest.mark.asyncio
async def test_perception_does_not_invent_ui_selectors(tmp_path):
    from piko.memory import LocalMemory
    from piko.orchestrator import Agent
    from piko.permissions import PermissionManager
    class OCR:
        def read(self, observation):
            return "FakeButton"
    store = LocalMemory(tmp_path / "perception.db")
    agent = Agent(None, None, store, PermissionManager(), ocr=OCR())
    summary = await agent._scene_summary(observed())
    assert "FakeButton" in summary
    assert "not action selectors" in summary
    assert len(observed().elements) == 1
    store.close()
