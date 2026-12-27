# Changelog

## 0.1.0a0 — unreleased

- Initial local session/orchestration core, permissions, Ollama integration, UIA bridge, verification, demo capture, draft Skills, API and testbench.
- Explicit disclaimer: Windows desktop and Ollama end-to-end acceptance criteria are not yet verified.

## Unreleased — Windows packaging and preview automation

- Bundle Python desktop agent into a Tauri NSIS Windows installer using a PyInstaller sidecar.
- Generate a local control token and loopback port automatically in packaged Windows builds.
- Add in-app Ollama model-role selection with installed-model and vision capability checks.
- Compile each pushed commit/PR on Windows; publish a prerelease and checksums only for successful `main` commits.
- Add CI pipeline tests and release documentation.

**Verification:** Python tests pass in the authoring Linux environment; Windows packaging, GitHub Actions and real Ollama have not been executed here.

## Unreleased — The app does what it is asked

- Rewrite how a route is made. The model used to receive the raw list of controls and had to invent the proof of every step; with the recommended model on a 4-core processor that did not finish within the time limit once in ten everyday requests. It now picks from a short list of names and cannot answer with a control that is not there, and Piko itself decides what must change on the screen.
- Read a window with one cached UI Automation request. Tell apart buttons that share a name, and support menus, tabs, checkboxes, dropdowns, links, text areas, message boxes that belong to the window, and Enter, Ctrl+S, Ctrl+F, Ctrl+T and Ctrl+Z.
- Add to a page of text instead of replacing it.
- When a menu, dialog or page must open first, do that part, look again and ask for a new approval.
- Start Ollama when it is installed but not running, and use a model that is already there. The recommended model is now `qwen3:4b-instruct`, which does not think aloud first.
- Fix **Demonstrate** and saved Skills, which could never start from the installed app: both needed the other program in front while you were clicking in Piko. You now choose the window, and Piko brings it forward.
- Wait up to two minutes for the first start, when Windows unpacks and scans the engine.
- Say every step, check and error in plain words. Approving is one button, which works only after the route has been on the screen for a moment.
- Restore a minimized window before working in it. Flash the taskbar button when Piko needs you.
- Remove Pillow, whose open vulnerability CVE-2026-137940 has no fixed version.

**Verification:** see the pull request for the measurements. The new tests drive Notepad, Edge, WinForms and WPF windows on GitHub's hosted Windows. Nothing here has been checked on a physical Windows 10/11 computer.

## Unreleased — Brand, website and a new look for the Workfield

- Add the Piko brand in `brand/`: guide, wordmark, icons, colours, type and the sculpted jelly mascot with a red button on its head. The typeface is Besley, and what you press or sign is drawn like the label on a honey jar. Everything is generated from `brand/tools/mark.mjs`.
- Add the website in `apps/site`: a three.js desk at night with Poly Haven objects, in English and Italian. It shows a run with a simulated approval, the cases in which Piko stops, what it does and what it says. Messages quoted on the page are checked against the Python sources by a test.
- The scene lowers its own quality when frames are late, and gives way to a picture on a computer that cannot draw it. The words and the simulated approval work without it.
- Publish the website to GitHub Pages from `main`, after its tests pass.
- Fix the website scene being black on real graphics cards: on the antialiased rim of the light cone one value fell below zero, and bloom spread the broken pixel over the screen. Broken pixels are now stopped before any blur, and a scene that still comes out black falls back to simpler effects or to the photograph.
- Restyle the desktop app with the same colours, type and mascot. Interface text is now entirely in English.
- Add **Reject** next to **Approve and run** for every route that waits for review. It cancels the session through the existing stop endpoint; nothing is dispatched.
- Show that the bundled backend is starting, instead of asking an installed app's user for a token.
- Fix: closing the installed app left its backend running. The packed backend is two processes, one that unpacks and Python itself, and only the first was ended. Both end now, and the installer check on Windows waits for both before it closes the window.
- Update `serde_json` to 1.0.157 in the desktop app, for RUSTSEC-2026-0649, 0650 and 0659.
- Describe the five lenses and the current interface rules in `docs/architecture/WORKFIELD.md`.

**Verification:** the site and the desktop interface were tested in Chromium on Linux, the interface against a simulated backend. An installer built from this branch was installed, opened, closed and removed under Wine 11 with Microsoft's WebView2 runtime and the backend of the last published preview; that is where the leftover backend showed up. For that run the file-drop hook was switched off, because Wine cannot handle it. The Python tests also pass with Windows Python 3.11. The 3D scene was only drawn in software: its weight is measured, its speed on a real graphics card is not. Nothing here has been checked on a physical Windows 10/11 computer.
