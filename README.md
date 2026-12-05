<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:ff5c8a,100:ffb347&height=240&section=header&text=piko&fontSize=96&fontColor=ffffff&fontAlignY=38&desc=Show%20me.%20I'll%20do%20it.&descSize=24&descAlignY=60&animation=fadeIn" alt="Piko. Show me. I'll do it." width="100%">
</p>

<p align="center">
  <img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&weight=600&size=20&pause=1000&color=FF5C8A&center=true&vCenter=true&width=640&height=40&lines=Observe.;Plan.;You+approve.;Execute.;Verify." alt="Observe. Plan. You approve. Execute. Verify.">
</p>

<p align="center">
  <a href="https://github.com/oakvx/piko/actions"><img alt="CI" src="https://github.com/oakvx/piko/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/oakvx/piko/releases"><img alt="Latest preview" src="https://img.shields.io/github/v/release/oakvx/piko?include_prereleases&label=preview&color=ff5c8a&style=flat-square"></a>
  <img alt="Status" src="https://img.shields.io/badge/status-alpha-ffb347?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/Windows-10%20%7C%2011%20x64-0078D4?logo=windows&logoColor=white&style=flat-square">
  <img alt="Python" src="https://img.shields.io/badge/python-3.11%E2%80%933.13-3776AB?logo=python&logoColor=white&style=flat-square">
  <img alt="Local first" src="https://img.shields.io/badge/inference-local%20only-2ea44f?style=flat-square">
  <img alt="Ollama" src="https://img.shields.io/badge/runs%20on-Ollama-000000?style=flat-square">
</p>

<h3 align="center">An agent that uses your PC like you do, and asks before it touches anything.</h3>

<p align="center"><a href="https://oakvx.github.io/piko/"><strong>Explore the interactive Piko 3D laboratory</strong></a> · <a href="https://oakvx.github.io/projects/piko/">Project case study</a></p>

The 3D laboratory runs a **simulated** consent and verification sequence. It never observes or controls the visitor’s desktop.

<!-- Uncomment once you have recorded it (ScreenToGif, 10-15s on the testbench), and upload it via an issue or put it in docs/:
<p align="center">
  <img src="docs/demo.gif" alt="Piko observing a window, proposing a plan and executing it after approval" width="860">
</p>
-->

Piko looks at the app in front of it, writes a plan with a local Ollama model, waits for you to read it, and only then clicks and types. No cloud, no background screen stream, no action without your approval.

> [!WARNING]
> **Alpha preview, not a stable release.** CI now verifies Python on Windows/Linux, real WinForms UI Automation, dependency audits and the packaged NSIS install/launch/close/uninstall lifecycle on a hosted Windows Server runner. It **does not** certify clean Windows 10/11 VMs or real Ollama reasoning/vision inference. Do not use Piko for sensitive, destructive or financial tasks.

## How it works

```mermaid
%%{init: {'theme':'dark','themeVariables':{'primaryColor':'#10141e','primaryBorderColor':'#ff5c8a','primaryTextColor':'#f5f6fa','lineColor':'#ffb347','fontFamily':'monospace'}}}%%
flowchart LR
    A["01 Observe<br/><sub>UI Automation</sub>"] --> B["02 Plan<br/><sub>local model, JSON</sub>"]
    B --> C{"03 Review<br/><sub>you approve</sub>"}
    C -- approve --> D["04 Execute<br/><sub>granted apps only</sub>"]
    C -- reject --> X(["Stop"])
    D --> E["05 Verify<br/><sub>UIA elements match</sub>"]
    E -- mismatch --> F(["Fail"])
    style C stroke:#ffb347,stroke-width:3px
```

| Step | What happens |
|---|---|
| **Observe** | Reads the foreground window through Windows UI Automation. Screenshots only when you ask. |
| **Plan** | The local model returns a structured JSON plan. |
| **Review** | You read it. Nothing runs until you approve. |
| **Execute** | Actions run only in apps you granted for this session. |
| **Verify** | Piko compares the expected UI state before and after each input action; a condition already true before dispatch is not proof of success. Wait actions may observe an already satisfied condition. |

Cancel any time. Pause takes effect at the next action boundary.

## Quick start

Windows 10/11 x64, Python 3.11–3.13, Ollama, and a local model that can produce structured JSON. A vision model is optional.

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[windows,dev]"
ollama list
piko serve --model YOUR_INSTALLED_MODEL --vision-model YOUR_VISION_MODEL
```

From source, `piko serve` prints a one-time token to paste into the UI. With an installed release the desktop app starts the backend itself and hands over the token through local IPC.

Or grab a build from [Releases](https://github.com/oakvx/piko/releases). Read [Windows installer](#windows-installer) first.

<details>
<summary><b>Desktop UI (Workfield) from source</b></summary>

```sh
cd apps/desktop
npm ci
npm run dev
```

`npm run check` and `npm run build` validate the frontend. `npm run tauri build` also needs Rust, the Microsoft C++ build tools and WebView2. See [Workfield design](docs/architecture/WORKFIELD.md).

The repository includes reviewed npm, Cargo and packaged Python dependency locks. CI uses `npm ci`, locked Rust metadata and a pinned Python Windows backend environment.

</details>

<details>
<summary><b>Try it on a safe target</b></summary>

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File examples/testbench.ps1
```

Run it in a second terminal, grant Piko access to the testbench only, keep it in the foreground, read the plan, approve. A real Windows WinForms UI Automation smoke test now runs in CI; use the local testbench for additional interactive acceptance.

</details>

## What's in the repo

- Session state machine on SQLite. Sessions interrupted by a restart are marked failed.
- Per-session, per-app permissions and validated UI Automation actions.
- Ollama model discovery, JSON planning, optional screenshot interpretation.
- Experimental M3 perception: fresh UIA plus optional local Tesseract OCR and renewed local vision at every adaptive review. OCR text informs planning only; it is never turned into executable selectors or stored.
- Consent-based, time-bounded Teach recorder with UIA observations, redacted structural mouse/navigation events and user-corrected draft creation.
- Versioned, importable/exportable draft Skills with rollback, execution history and text-only `{{parameter}}` binding at review time.
- Loopback-only, token-protected API.
- Workfield, the React/Tauri interface.

## Safety

| Rule | |
|---|---|
| No autonomous default | Every run needs an app permission for the session and explicit plan approval. |
| Local inference only | No cloud provider is configured. |
| Screenshots on request | One at a time. No background stream. |
| Credentials blocked | Password-field and credential windows are refused. |
| Loopback API | Not reachable from the network. |

Details: [Security constraints](docs/security/BOUNDARIES.md).

## M3 local OCR (experimental)

Install Tesseract OCR separately, then set `PIKO_ENABLE_OCR=1` in the backend environment to allow OCR *only for an already-approved window*. Screenshots must be available from that window. OCR is read-only, best-effort, time bounded, and returned as transient untrusted planning context. It cannot authorize clicks, coordinates, alternate windows or text entry. Missing Tesseract silently falls back to UIA/vision. Do not use Piko around sensitive information.

## Known limitations

- Capture uses `mss` on the foreground window, not Windows.Graphics.Capture. A partly covered window can be captured wrong.
- Depends on the accessibility metadata apps expose. No general OCR, no coordinate grounding.
- Teach records approved mouse/navigation events and screenshots but never raw typed characters. Inference is tentative and requires user correction; a successful replay does not automatically certify a Skill.
- Standard plans remain fixed. Experimental adaptive mode proposes one step at a time and requires a fresh revision-specific approval for every subsequent step. It stays in the same pinned window, stops on uncertain dispatch or verification failure, and allows at most eight route reviews per session. A structural navigation checkpoint proves only that a new UIA control appeared, not that the overall goal succeeded. No adaptive fragments can be saved as Skills.
- Native UIA COM calls already in flight cannot be forcibly killed safely. Emergency stop releases Piko-owned keys and prevents later dispatch after blocked target resolution; a resumed session must revalidate the next action.
- No offline gaming adapter, no live screen streaming, no long autonomous runs. Adaptive mode does not support switching to a different HWND (including separate dialog windows), multi-app tasks or autonomous goal-level verification.

## Tests

Run the M4 deterministic benchmark from the repository root with `python -m benchmarks.run --repeats 5 --output /tmp/piko-benchmark.json`. Results are from mocked UIA, **not** from real Windows or Ollama. The existing native WinForms and real Ollama acceptance suites remain separate gates.


```sh
python -m pip install -e '.[dev]'
python -m pytest -q
python -m compileall -q src tests
```

The portable suite covers contracts, state, permissions, persisted evidence and Skill reuse. Separate Windows CI runs a real WinForms target, foreground-switch denial and installer lifecycle smoke. Actual local Ollama model inference remains an explicit, separately configured acceptance gate.

## Windows installer

[Weekly maintenance](docs/development/MAINTENANCE.md) runs read-only tests, documentation checks and dependency validation even when no new commit lands. It never manufactures commits or publishes releases; genuine, reviewed changes still trigger the normal preview pipeline.


Every push and PR builds an NSIS x64 installer with the Python backend bundled. Green builds on `main` are published as prereleases with a SHA-256 checksum.

Each main prerelease requires successful compilation, dependency audits, a Windows UIA smoke and a hosted-Windows NSIS install/launch/sidecar-close/uninstall smoke. These checks do not replace clean Windows 10/11 installation, upgrade, reboot and Ollama E2E validation. Check [Actions](https://github.com/oakvx/piko/actions) and [Releases](https://github.com/oakvx/piko/releases) for what exists, and [Preview releases](docs/development/PREVIEW_RELEASES.md) for how the pipeline works.

## Credits

Orchestration, state machine, Skill schema, UI and mascot were written for Piko. It builds on Python, FastAPI, SQLite, the Ollama API, Windows UI Automation, React and Tauri. No third-party agent framework, prompt pack, mascot or UI template is included.

Design notes: [Architecture](docs/architecture/DECISIONS.md).

<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:ffb347,100:ff5c8a&height=100&section=footer" width="100%" alt="">
</p>


## Windows-first local setup and Live Coach (experimental)

The installed Piko desktop opens a first-run setup when the Ollama runtime is
missing. System recommends a local reasoning and optional vision model based on
RAM, available disk and detectable NVIDIA VRAM. After explicit consent, Piko
downloads the official Ollama installer, verifies its Authenticode signature,
installs it for the current user and pulls the selected local models. No cloud
account or API key is needed; **model and runtime downloads do require internet**.
The NSIS installer itself intentionally does not bundle Ollama's multi-GB
redistributable or delete a user's pre-existing Ollama/models on uninstall.

**No executable names required:** Workfield presents a local, searchable
Windows task switcher with grouped application windows, optional suggestions
based on the user's goal, and a one-shot click-to-pick crosshair. Installed
apps can be searched through Start Menu shortcuts and opened only after user
confirmation. Piko independently pins and rechecks HWND/PID/process identity;
a separately reviewed action activates only the approved target. UIA planning
does not require the application to be foreground. HWND-specific screenshots
are best-effort; untrusted or unavailable pixels safely fall back to UIA.

The optional **Coach** lens also uses the visual app picker, and captures the approved foreground game window at a
bounded interval and generates tips using local Ollama vision. Capture stops on
request, expiry or invalid window identity. It neither stores captured frames
nor controls the game. The compact Piko overlay works best in borderless or
windowed games; protected/exclusive-fullscreen capture may be unavailable.

See [Windows setup, background targeting and Coach limitations](docs/development/LOCAL_DESKTOP_SETUP_AND_COACH.md).
