<p align="center">
  <a href="https://oakvx.github.io/piko/"><img src="brand/social/banner.jpg" alt="Piko, a small robot made of honey jelly with a red button on its head, waves from under a desk lamp. The Windows agent that asks before it touches." width="100%"></a>
</p>

<p align="center">
  <a href="https://github.com/oakvx/piko/actions/workflows/ci.yml"><img alt="Checks" src="https://github.com/oakvx/piko/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/oakvx/piko/releases"><img alt="Latest preview" src="https://img.shields.io/github/v/release/oakvx/piko?include_prereleases&label=preview&color=cf5f0c&labelColor=0d0a07"></a>
</p>

Piko uses Windows programs for you. It looks at the one window you pick, writes a plan with a local Ollama model and waits for you to read it. It clicks and types only after you approve. Nothing goes to the cloud, and nothing streams your screen in the background.

See it move on [its website](https://oakvx.github.io/piko/), take a build from [Releases](https://github.com/oakvx/piko/releases) after reading [Windows installer](#windows-installer), or [run it from source](#quick-start).

> [!WARNING]
> **Alpha preview, not a stable release.** CI verifies Python on Windows and Linux, real WinForms UI Automation, dependency audits and the packaged NSIS install, launch, close and uninstall lifecycle on a hosted Windows Server runner. It **does not** certify clean Windows 10/11 machines or real Ollama reasoning and vision inference. Do not use Piko for sensitive, destructive or financial tasks.

## How it works

```mermaid
%%{init: {'theme':'base','themeVariables':{'primaryColor':'#241a10','primaryBorderColor':'#f2a31f','primaryTextColor':'#f3e6cf','lineColor':'#b4771c','edgeLabelBackground':'#241a10'}}}%%
flowchart LR
    observe[Observe] --> plan[Plan] --> review{"Review<br/>your turn"}
    review -- approve --> execute[Execute] --> verify[Verify]
    review -- reject --> none([Nothing touched])
    verify -- not as expected --> fail([Stops and says so])
    style review fill:#f3e6cf,color:#1a0a03,stroke:#e0261c,stroke-width:3px
```

| Step | What happens |
|---|---|
| **Observe** | Reads the window you picked through Windows UI Automation. Screenshots only when you ask. |
| **Plan** | The local model chooses among the controls that are really in the window. Piko turns its answer into at most twenty-four steps, and decides for each one what must change on the screen. |
| **Review** | You read it. Nothing runs until you approve. |
| **Execute** | Actions run only in apps you granted for this session. |
| **Verify** | Piko compares the expected UI state before and after each input action. A condition already true before dispatch is not proof of success. Wait actions may observe an already satisfied condition. |

Cancel any time. Pause takes effect at the next action boundary.

![Piko with one hand up beside a laptop: the text editor it wants to write in is outlined, and it is waiting for a yes](brand/social/asks.jpg)

## The app

![The Workfield: a goal and a window on the left, a three-step route on a paper label in the middle with Approve and Reject, evidence on the right](docs/images/workfield.webp)

<p align="center"><sub>Example data, from the <a href="examples/testbench.ps1">test window</a> in this repository.</sub></p>

- **Workfield.** Write a goal, pick a window, read the route, approve or reject it. When a menu or a dialog has to open first, Piko does that part, looks again and asks again. “One step at a time”, in the options, does so after every step.
- **Demonstrate.** Do the job once and let Piko watch: UI Automation observations, screenshots and redacted mouse and navigation events of one window, for as long as you allow. Never the characters you type. You get a draft to correct.
- **Library.** Versioned draft Skills you can import, export and roll back, with an execution history and text-only `{{parameter}}` values filled in at review time.
- **Coach.** Optional advice while you play, from pictures of the game window that are never stored. It has no controls and presses nothing.
- **System.** Local model setup, connection and permissions.

The look, the voice and the mascot are described in the [brand guide](brand/README.md).

## Quick start

You need Windows 10/11 x64, Python 3.11 to 3.13, Ollama, and a local model that can produce structured JSON. A vision model is optional.

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[windows,dev]"
ollama list
piko serve --model YOUR_INSTALLED_MODEL --vision-model YOUR_VISION_MODEL
```

From source, `piko serve` prints a one-time token to paste into the UI. With an installed release the desktop app starts the backend itself and hands over the token through local IPC.

<details>
<summary><b>Desktop UI from source</b></summary>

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

Run it in a second terminal, pick its window, read the plan, approve. A real WinForms UI Automation smoke test runs in CI; use the local test window for additional interactive acceptance.

</details>

<details>
<summary><b>The website from source</b></summary>

```sh
cd apps/site
npm ci
npm run dev
```

See [the website notes](apps/site/README.md).

</details>

## First run

**Local models.** When the Ollama runtime is missing, the installed app opens a first-run setup. When it is installed but not running, Piko starts it. System recommends a reasoning model and an optional vision model from the RAM, free disk and NVIDIA VRAM it can detect. After explicit consent, Piko downloads the official Ollama installer, verifies its Authenticode signature, installs it for the current user and pulls the selected local models. No cloud account or API key is needed; **model and runtime downloads do require internet**. The NSIS installer itself intentionally does not bundle Ollama's multi-GB redistributable, or delete a user's existing Ollama and models on uninstall.

**No executable names.** The app shows a local, searchable list of open windows grouped by application, suggests one when your goal names it, and lets you choose by clicking the window itself. Installed apps can be searched through Start Menu shortcuts and are opened only after you confirm. Piko pins and rechecks HWND, PID and process identity; a separately reviewed action activates only the approved target. Planning through UI Automation does not need the application to be in front. Window screenshots are best effort, and untrusted or unavailable pixels fall back to UI Automation.

**Coach** works best in borderless or windowed games. Protected and exclusive-fullscreen capture may be unavailable. Capture stops on request, on expiry or when the window's identity is no longer valid.

Read [Windows setup, background targeting and Coach limitations](docs/development/LOCAL_DESKTOP_SETUP_AND_COACH.md) for the details.

## Safety

| Rule | |
|---|---|
| No autonomous default | Every run needs an app permission for the session and explicit plan approval. |
| Local inference only | No cloud provider is configured. |
| Screenshots on request | One at a time. No background stream. |
| Credentials blocked | Password-field and credential windows are refused. |
| Loopback API | Protected by a token and not reachable from the network. |

Details: [Security constraints](docs/security/BOUNDARIES.md).

## Known limitations

- A picture you ask for uses `mss` when the window is in front and `PrintWindow` when it is not, never Windows.Graphics.Capture. Some protected or GPU-drawn windows come back empty.
- Piko depends on the accessibility metadata apps expose. No general OCR, no coordinate grounding.
- Teach records approved mouse and navigation events and screenshots but never raw typed characters. Inference is tentative and requires user correction; a successful replay does not automatically certify a Skill.
- “The window answered” is the proof used for a click: something Piko can read in the reviewed window changed. It does not prove that the change is the one you wanted.
- A route continues in parts when controls appear only later. Every part needs a fresh, revision-specific approval. It stays in the same pinned window, stops on uncertain dispatch or verification failure, and allows at most eight route reviews per session. A structural navigation checkpoint proves only that a new UIA control appeared, not that the overall goal succeeded. Routes in several parts cannot be saved as Skills.
- Native UIA COM calls already in flight cannot be forcibly killed safely. Emergency stop releases Piko-owned keys and prevents later dispatch after blocked target resolution; a resumed session must revalidate the next action.
- No offline gaming adapter, no live screen streaming, no long autonomous runs. A dialog that belongs to the reviewed window counts as part of it; Piko does not move to other windows, and there are no multi-app tasks or autonomous goal-level verification.

<details>
<summary><b>Local OCR (experimental, off by default)</b></summary>

Install Tesseract OCR separately, then set `PIKO_ENABLE_OCR=1` in the backend environment to allow OCR *only for an already approved window*. Screenshots must be available from that window. OCR is read-only, best effort, time bounded, and returned as transient untrusted planning context: it is never stored. It cannot authorize clicks, coordinates, alternate windows or text entry, and it is never turned into executable selectors. Missing Tesseract silently falls back to UI Automation and vision. Do not use Piko around sensitive information.

</details>

## Tests

```sh
python -m pip install -e '.[dev]'
python -m pytest -q
python -m compileall -q src tests
```

The portable suite covers contracts, state, permissions, persisted evidence and Skill reuse. Separate Windows CI runs a real WinForms target, foreground-switch denial and an installer lifecycle smoke test. Actual local Ollama model inference remains an explicit, separately configured acceptance gate.

`python -m benchmarks.run --repeats 5 --output /tmp/piko-benchmark.json` runs the deterministic benchmark from the repository root. Its results are from mocked UIA, **not** from real Windows or Ollama. The native WinForms and real Ollama acceptance suites remain separate gates.

## Windows installer

Every push and PR builds an NSIS x64 installer with the Python backend bundled. Green builds on `main` are published as prereleases with a SHA-256 checksum. The installer is not signed, so Windows will warn you before opening it.

Each main prerelease requires successful compilation, dependency audits, a Windows UIA smoke test and a hosted-Windows NSIS install, launch, sidecar-close and uninstall smoke test. These checks do not replace clean Windows 10/11 installation, upgrade, reboot and Ollama end-to-end validation. Check [Actions](https://github.com/oakvx/piko/actions) and [Releases](https://github.com/oakvx/piko/releases) for what exists, and [Preview releases](docs/development/PREVIEW_RELEASES.md) for how the pipeline works.

[Weekly maintenance](docs/development/MAINTENANCE.md) runs read-only tests, documentation checks and dependency validation even when no new commit lands. It never manufactures commits or publishes releases.

## What's in the repo

| Folder | What it holds |
|---|---|
| `src/piko` | The local agent in Python: session state machine on SQLite, permissions, UI Automation actions, Ollama planning, Teach, Skills, Coach and the loopback API |
| `apps/desktop` | The app: React and Tauri |
| [`apps/site`](apps/site/README.md) | The website: one desk, one lamp, one Piko, in three.js |
| [`brand`](brand/README.md) | The brand guide, the logos, the icons and the sculpture of the mascot |
| `docs` | [Architecture](docs/architecture/DECISIONS.md), security boundaries and development notes |
| `tests`, `benchmarks`, `examples` | Portable and Windows tests, the benchmark, the safe test window |

Sessions interrupted by a restart are marked failed. They never resume by themselves.

## Credits

Orchestration, state machine, Skill schema, UI and mascot were written for Piko. It builds on Python, FastAPI, SQLite, the Ollama API, Windows UI Automation, React and Tauri. No third-party agent framework, prompt pack, mascot or UI template is included.

The website runs on [three.js](https://threejs.org), postprocessing and N8AO. The objects on the desk come from [Poly Haven](https://polyhaven.com) and are in the public domain (CC0); their authors are thanked by name at the bottom of the site. The typeface is [Besley](https://indestructibletype.com/Besley.html) by Owen Earl, under the SIL Open Font License 1.1.
