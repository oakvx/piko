"""Optional REAL Ollama smoke test. No mocks, no implicit model downloads.

Run only in a controlled environment with installed local Ollama:
  $env:PIKO_REAL_OLLAMA = '1'
  $env:PIKO_OLLAMA_REASONING_MODEL = '<installed structured-output model>'
  $env:PIKO_OLLAMA_VISION_MODEL = '<installed vision model>'
  python -m pytest -q tests/real/test_ollama_inference.py

The test fails on malformed models or inference. By default the suite is
SKIPPED; when PIKO_REAL_OLLAMA=1, BOTH model roles are mandatory and a
missing model fails instead of silently making the acceptance appear green.
"""
from __future__ import annotations

import os
import time

import pytest

from piko.contracts import Observation, UIElement
from piko.ollama import OllamaProvider
from piko.pixels import png_base64


pytestmark = pytest.mark.skipif(
    os.environ.get("PIKO_REAL_OLLAMA") != "1",
    reason="Requires explicitly authorized local Ollama inference test",
)


# Enough of an alphabet for one picture, five by seven dots a letter.
LETTERS = {
    "A": "01110 10001 10001 11111 10001 10001 10001", "E": "11111 10000 10000 11110 10000 10000 11111",
    "G": "01110 10001 10000 10111 10001 10001 01110", "I": "01110 00100 00100 00100 00100 00100 01110",
    "N": "10001 11001 10101 10011 10001 10001 10001", "S": "01111 10000 10000 01110 00001 00001 11110",
    "T": "11111 00100 00100 00100 00100 00100 00100", "U": "10001 10001 10001 10001 10001 10001 01110",
    "V": "10001 10001 10001 10001 10001 01010 00100", "W": "10001 10001 10001 10101 10101 11011 10001",
    ":": "00000 00100 00100 00000 00100 00100 00000", " ": "00000 00000 00000 00000 00000 00000 00000",
}


def picture_of(*lines: str) -> str:
    dot, width, height = 4, 420, 40 + 56 * len(lines)
    pixels = bytearray(b"\xff" * (width * height * 3))
    for row, line in enumerate(lines):
        for column, letter in enumerate(line):
            for y, dots in enumerate(LETTERS[letter].split()):
                for x, on in enumerate(dots):
                    if on == "0":
                        continue
                    left = 20 + (column * 6 + x) * dot
                    for line_y in range(20 + row * 56 + y * dot, 20 + row * 56 + (y + 1) * dot):
                        start = (line_y * width + left) * 3
                        pixels[start:start + dot * 3] = bytes(dot * 3)
    return png_base64(bytes(pixels), (width, height))


@pytest.mark.asyncio
async def test_real_local_reasoning_model_generates_validated_plan():
    reasoning = os.environ.get("PIKO_OLLAMA_REASONING_MODEL")
    assert reasoning, "Set PIKO_OLLAMA_REASONING_MODEL to an installed local model"
    provider = OllamaProvider(reasoning_model=reasoning, timeout=300)
    try:
        installed = {model["name"] for model in await provider.models()}
        assert reasoning in installed, f"Reasoning model {reasoning} is not installed"
        observation = Observation(
            window_title="Controlled test interface",
            process_id=25,
            executable="demo.exe",
            elements=[
                UIElement(automation_id="SaveButton", control_type="Button",
                          name="Save", enabled=True),
                UIElement(automation_id="StatusLabel", control_type="Text",
                          name="Status", value="Waiting"),
            ],
        )
        started = time.perf_counter()
        plan = await provider.plan(
            "Click Save and verify that StatusLabel reads Done",
            observation,
        )
        elapsed_ms = (time.perf_counter() - started) * 1000
        assert plan.actions, "Model returned no actions"
        assert any(a.kind == "ui.click" and a.automation_id == "SaveButton"
                   for a in plan.actions), "Model did not plan the requested Save click"
        assert all(action.automation_id in {"SaveButton", "StatusLabel", None}
                   for action in plan.actions)
        assert elapsed_ms > 0
        assert provider.last_latency_ms is not None
        assert provider.last_latency_ms > 0
        print(f"Real reasoning inference: {reasoning}, {elapsed_ms:.0f} ms")
    finally:
        await provider.close()


@pytest.mark.asyncio
async def test_real_local_vision_model_interprets_image():
    vision = os.environ.get("PIKO_OLLAMA_VISION_MODEL")
    assert vision, "Set PIKO_OLLAMA_VISION_MODEL to an installed local vision model"
    reasoning = os.environ.get("PIKO_OLLAMA_REASONING_MODEL") or vision
    observation = Observation(
        window_title="Controlled synthetic screenshot (real inference)",
        process_id=25,
        executable="demo.exe",
        elements=[],
        image_base64=picture_of("SAVE", "STATUS: WAITING"),
    )
    provider = OllamaProvider(reasoning_model=reasoning, vision_model=vision, timeout=300)
    try:
        installed = {model["name"] for model in await provider.models()}
        assert vision in installed, f"Vision model {vision} is not installed"
        capabilities = await provider.capabilities(vision)
        assert "vision" in capabilities, f"Model {vision} has no vision capability"
        started = time.perf_counter()
        summary = await provider.interpret(observation)
        elapsed_ms = (time.perf_counter() - started) * 1000
        assert isinstance(summary, str) and summary.strip()
        assert "save" in summary.casefold(), "Vision model did not identify SAVE control"
        assert any(word in summary.casefold() for word in ("waiting", "status")), (
            "Vision model did not identify status text"
        )
        assert provider.last_latency_ms is not None
        print(f"Real vision inference: {vision}, {elapsed_ms:.0f} ms")
    finally:
        await provider.close()
