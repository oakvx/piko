"""M3 opt-in local OCR. OCR is never an action-target authority."""
from __future__ import annotations

import base64
import binascii
import re
import shutil
import subprocess
from collections.abc import Callable

from piko.contracts import Observation

MAX_IMAGE_BYTES = 5_000_000
MAX_OCR_CHARS = 1000


class OcrReader:
    """Best-effort OCR of exactly the consented observation's in-memory image.

    Tesseract is a separately installed local executable. No network, temp
    files, global screen capture, coordinates, persistence or shell execution.
    """

    def __init__(self, *, binary: str | None = None,
                 runner: Callable[..., subprocess.CompletedProcess] = subprocess.run) -> None:
        self.binary = binary if binary is not None else shutil.which("tesseract")
        self.runner = runner

    def read(self, observation: Observation) -> str | None:
        if not self.binary or not observation.image_base64:
            return None
        if any(element.is_password for element in observation.elements):
            return None
        if len(observation.image_base64) > MAX_IMAGE_BYTES * 4 // 3 + 8:
            return None
        try:
            raw = base64.b64decode(observation.image_base64, validate=True)
        except (ValueError, binascii.Error):
            return None
        if len(raw) > MAX_IMAGE_BYTES or len(raw) < 8:
            return None
        if not (raw.startswith(b"\\x89PNG\\r\\n\\x1a\\n")
                or raw.startswith(b"\\xff\\xd8\\xff")):
            return None
        try:
            result = self.runner(
                [self.binary, "stdin", "stdout", "--psm", "11"],
                input=raw, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                timeout=4, check=False,
            )
        except (OSError, subprocess.SubprocessError):
            return None
        if result.returncode != 0:
            return None
        text = result.stdout.decode("utf-8", errors="replace")
        # No raw pixels or OCR results enter the audit ledger. Text can only
        # influence a still-reviewed model proposal, never selectors.
        return re.sub(r"\\s+", " ", text).strip()[:MAX_OCR_CHARS] or None
