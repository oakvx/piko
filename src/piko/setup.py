"""Explicit local-first Ollama setup and conservative hardware recommendations.

Nothing is downloaded without a user's explicit /setup/install action.
No screenshot, prompt, input, machine identifier, or model inference is sent
anywhere except the local Ollama loopback. Only model binaries are downloaded
from the Ollama registry by the local Ollama daemon.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

import httpx

from piko.ollama import OllamaProvider, check_service

logger = logging.getLogger(__name__)


def _valid_model_tag(value) -> bool:
    """Config files are untrusted, even though stored only on this computer."""
    import re

    return (isinstance(value, str) and
            re.fullmatch(r"[A-Za-z0-9_.:-]{1,150}", value) is not None and
            ":cloud" not in value.casefold() and
            not value.casefold().endswith("-cloud"))


def load_model_selection(root: Path) -> tuple[str | None, str | None]:
    path = root / "model-selection.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None, None
    if not isinstance(data, dict) or not _valid_model_tag(data.get("reasoning")):
        return None, None
    vision = data.get("vision")
    if vision is not None and not _valid_model_tag(vision):
        return None, None
    return data["reasoning"], vision


def save_model_selection(root: Path, reasoning: str, vision: str | None) -> None:
    if not _valid_model_tag(reasoning) or (vision is not None and not _valid_model_tag(vision)):
        raise ValueError("Refusing invalid or cloud model identifiers")
    root.mkdir(parents=True, exist_ok=True)
    import uuid

    temporary = root / ("model-selection-" + uuid.uuid4().hex + ".tmp")
    try:
        temporary.write_text(json.dumps({"reasoning": reasoning, "vision": vision}),
                             encoding="utf-8")
        os.replace(temporary, root / "model-selection.json")
    finally:
        temporary.unlink(missing_ok=True)


# The "instruct" build answers at once. The plain qwen3:4b was trained to think aloud
# first and loses its way when it may not; it stays here for those who already have it.
MODELS = {
    "qwen3:4b-instruct": ("reasoning", 2.5),
    "qwen2.5:1.5b": ("reasoning", 1.0),
    "qwen3:4b": ("reasoning", 2.5),
    "qwen3:8b": ("reasoning", 5.2),
    "qwen3-vl:2b-instruct": ("vision", 1.9),
}
INSTALLER_URL = "https://ollama.com/download/OllamaSetup.exe"


def hardware_profile() -> dict:
    """Use local, coarse RAM/GPU facts; never upload a hardware fingerprint."""
    try:
        import psutil

        ram_gb = round(psutil.virtual_memory().total / (1024 ** 3), 1)
        cpu = psutil.cpu_count(logical=False) or psutil.cpu_count() or 1
    except ImportError:
        ram_gb = 8.0
        cpu = os.cpu_count() or 1
    gpu_vram_gb = None
    try:
        gpu_probe = shutil.which("nvidia-smi")
        if gpu_probe is None:
            raise FileNotFoundError("NVIDIA telemetry CLI absent")
        # Do not execute an arbitrary nvidia-smi dropped into Piko's working
        # directory or a user-writable PATH component.
        if sys.platform == "win32":
            allowed_roots = [
                Path(os.environ.get("ProgramFiles", r"C:\\Program Files")),
                Path(os.environ.get("ProgramFiles(x86)", r"C:\\Program Files (x86)")),
                Path(os.environ.get("SystemRoot", r"C:\\Windows")),
            ]
            resolved = Path(gpu_probe).resolve()
            if not any(resolved.is_relative_to(root.resolve()) for root in allowed_roots):
                raise FileNotFoundError("Untrusted NVIDIA CLI location")
        output = subprocess.run(
            [gpu_probe, "--query-gpu=memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=5, check=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).stdout
        gpu_vram_gb = round(max(float(x.strip()) for x in output.splitlines()
                                if x.strip()) / 1024, 1)
    except (FileNotFoundError, subprocess.SubprocessError, ValueError):
        pass
    free_gb = round(shutil.disk_usage(Path.home()).free / (1024 ** 3), 1)
    # Conservative CPU defaults for machines whose GPU VRAM cannot be verified.
    # A computer sold with 8 GB reports a little less. The 1.5B model makes twice the
    # mistakes, so it is only for computers that cannot hold the 4B one.
    if ram_gb < 7 or free_gb < 8:
        reasoning = "qwen2.5:1.5b"
        vision = None
    elif ram_gb >= 16 and gpu_vram_gb is not None and gpu_vram_gb >= 8:
        reasoning = "qwen3:8b"
        vision = "qwen3-vl:2b-instruct"
    else:
        reasoning = "qwen3:4b-instruct"
        vision = "qwen3-vl:2b-instruct" if ram_gb >= 12 and free_gb >= 10 else None
    return {
        "ram_gb": ram_gb, "cpu_cores": cpu, "gpu_vram_gb": gpu_vram_gb,
        "free_disk_gb": free_gb, "reasoning_model": reasoning,
        "vision_model": vision,
        "vision_optional": True,
        "estimate_download_gb": round(sum(MODELS[m][1] for m in
                                          [reasoning, vision] if m), 1),
        "note": ("I found no NVIDIA card, so I chose a model that also runs on the processor."
                 if gpu_vram_gb is None else
                 "Chosen for your memory, graphics card and free disk space."),
    }


def find_ollama_binary() -> Path | None:
    choices = []
    if sys.platform == "win32":
        home = Path(os.environ.get("LOCALAPPDATA", Path.home()))
        choices.extend([home / "Programs" / "Ollama" / "ollama.exe",
                        home / "Ollama" / "ollama.exe"])
    found = shutil.which("ollama")
    if found:
        choices.append(Path(found))
    return next((item for item in choices if item.is_file()), None)


def install_official_ollama(update) -> None:
    """Download official per-user installer, verify Authenticode, then execute.

    Do not silently execute or trust a mutable, unsigned installer. A failed
    signature causes hard failure, never a fallback to unsigned execution.
    """
    if sys.platform != "win32":
        raise RuntimeError("Automatic Ollama installation is supported on Windows only")
    with tempfile.TemporaryDirectory(prefix="piko-ollama-") as folder:
        target = Path(folder) / "OllamaSetup.exe"
        update("downloading-runtime", 0)
        req = urllib.request.Request(INSTALLER_URL, headers={"User-Agent": "Piko-Local-Setup/1"})
        total = 0
        with urllib.request.urlopen(req, timeout=60) as response, target.open("wb") as out:
            # One fixed official origin: forbid redirecting the executable
            # download to an unrelated host.
            final_url = response.geturl()
            from urllib.parse import urlsplit
            if urlsplit(final_url).scheme != "https" or urlsplit(final_url).hostname not in {
                "ollama.com", "github.com", "release-assets.githubusercontent.com",
                "objects.githubusercontent.com",
            }:
                raise RuntimeError("Installer redirected to an unapproved origin")
            estimated = int(response.headers.get("Content-Length", "0"))
            while chunk := response.read(1024 * 1024):
                total += len(chunk)
                if total > 3_000_000_000:
                    raise RuntimeError("Official installer exceeded safety size cap")
                out.write(chunk)
                update("downloading-runtime", round(total / estimated * 100)
                       if estimated else 0)
        update("verifying-signature", 0)
        check = (
            "$s = Get-AuthenticodeSignature -LiteralPath $env:PIKO_SETUP_EXE; "
            "if ($s.Status -ne 'Valid' -or $null -eq $s.SignerCertificate "
            "-or $s.SignerCertificate.Subject -notmatch 'Ollama') { exit 1 }"
        )
        env = {**os.environ, "PIKO_SETUP_EXE": str(target)}
        verified = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", check],
            env=env, timeout=120, capture_output=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if verified.returncode != 0:
            raise RuntimeError("Ollama installer Authenticode signature verification failed")
        update("installing-runtime", 0)
        installed = subprocess.run(
            [str(target), "/VERYSILENT", "/NORESTART", "/SUPPRESSMSGBOXES"],
            timeout=1800, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if installed.returncode != 0:
            raise RuntimeError("Official Ollama installer failed")
    if find_ollama_binary() is None:
        raise RuntimeError("Ollama installer finished but the CLI could not be located")


class SetupCoordinator:
    def __init__(self, provider: OllamaProvider, on_models_selected) -> None:
        self.provider = provider
        self.on_models_selected = on_models_selected
        self._task: asyncio.Task | None = None
        # Hardware probing (notably nvidia-smi) must not block each UI poll.
        self._hardware = hardware_profile()
        self.state = {"stage": "idle", "progress": 0, "error": None,
                      "reasoning": None, "vision": None}
        self._starting = asyncio.Lock()
        self._running: bool | None = None
        self._checked_at = 0.0

    async def refresh(self) -> None:
        """Know whether Ollama answers, without asking at every look at the screen."""
        if time.monotonic() - self._checked_at < 8 and self._running is not None:
            return
        self._checked_at = time.monotonic()
        self._running = await check_service()

    async def wake(self) -> bool:
        """Start an Ollama that is installed but not running, and use a model it already has.

        Ollama does not always start with Windows. Without this, Piko works on the day
        of the set-up and stops working after the first restart of the computer.
        """
        try:
            if not await check_service():
                if find_ollama_binary() is None:
                    return False
                await self._ensure_service()
            self._running, self._checked_at = True, time.monotonic()
            if not self.provider.reasoning_model:
                installed = {item["name"] for item in await self.provider.models()}
                preferred = [self._hardware["reasoning_model"],
                             *(name for name, (role, _) in MODELS.items() if role == "reasoning")]
                found = next((name for name in preferred if name in installed), None)
                if found:
                    self.provider.reasoning_model = found
                    self.on_models_selected(self.provider.vision_model)
            return True
        except Exception as exc:
            logger.warning("Ollama did not start: %s", type(exc).__name__)
            return False

    def status(self) -> dict:
        return {**self.state, "ollama_running": self._running, "running": bool(self._task and not self._task.done()),
                "hardware": self._hardware,
                "ollama_installed": find_ollama_binary() is not None}

    def _update(self, stage: str, progress: int = 0) -> None:
        self.state.update(stage=stage, progress=progress)

    def start(self, reasoning: str, vision: str | None) -> None:
        if self._task is not None and not self._task.done():
            raise ValueError("Ollama setup already running")
        if reasoning not in MODELS or MODELS[reasoning][0] != "reasoning":
            raise ValueError("Choose an approved local reasoning model")
        if vision is not None and (vision not in MODELS or MODELS[vision][0] != "vision"):
            raise ValueError("Choose an approved local vision model or disable it")
        profile = hardware_profile()
        if profile["free_disk_gb"] < sum(MODELS[x][1] for x in (reasoning, vision) if x) + 4:
            raise ValueError("Not enough disk space for Ollama and the selected models")
        self.state = {"stage": "starting", "progress": 0, "error": None,
                      "reasoning": reasoning, "vision": vision}
        self._task = asyncio.create_task(self._configure(reasoning, vision))

    async def _ensure_service(self) -> None:
        async with self._starting:
            await self._start_service()

    async def _start_service(self) -> None:
        if await check_service():
            return
        binary = find_ollama_binary()
        if binary is None:
            raise RuntimeError("Ollama CLI is unavailable after installation")
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.Popen([str(binary), "serve"], stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         env={**os.environ, "OLLAMA_HOST": "127.0.0.1:11434",
                              "OLLAMA_NO_CLOUD": "1"}, creationflags=flags)
        for _ in range(30):
            if await check_service():
                return
            await asyncio.sleep(1)
        raise RuntimeError("Local Ollama service did not start")

    async def _pull(self, model: str) -> None:
        self._update("downloading-model", 0)
        async with httpx.AsyncClient(base_url="http://127.0.0.1:11434",
                                     timeout=None, trust_env=False) as client:
            async with client.stream("POST", "/api/pull",
                                     json={"model": model, "stream": True}) as response:
                response.raise_for_status()
                completed = False
                async for line in response.aiter_lines():
                    if not line:
                        continue
                    result = json.loads(line)
                    if result.get("error"):
                        raise RuntimeError("Ollama model pull failed")
                    if result.get("status") == "success":
                        completed = True
                    if result.get("total"):
                        self._update("downloading-model", min(
                            100, round(100 * result.get("completed", 0) / result["total"])))
                if not completed:
                    raise RuntimeError("Ollama model download ended without success")

    async def _configure(self, reasoning: str, vision: str | None) -> None:
        try:
            if not await check_service() and find_ollama_binary() is None:
                await asyncio.to_thread(install_official_ollama, self._update)
            self._update("starting-runtime", 0)
            await self._ensure_service()
            installed = {item["name"] for item in await self.provider.models()}
            for model in (reasoning, vision):
                if model and model not in installed:
                    self.state["current_model"] = model
                    await self._pull(model)
            self.provider.reasoning_model = reasoning
            self.provider.vision_model = vision
            self.on_models_selected(vision)
            self._update("ready", 100)
            self.state["error"] = None
        except Exception as exc:
            self.state["error"] = str(exc)[:260]
            self._update("failed", 0)
