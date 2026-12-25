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

## Unreleased — Brand, website and a new look for the Workfield

- Add the Piko brand in `brand/`: guide, wordmark, icons, colours, type and the sculpted jelly mascot with a red button on its head. Everything is generated from `brand/tools/mark.mjs`.
- Add the website in `apps/site`: a three.js desk at night with Poly Haven objects, in English and Italian. It explains the five steps with a simulated approval, the ways Piko stops, what it does and what it says. Messages quoted on the page are checked against the Python sources by a test.
- Publish the website to GitHub Pages from `main`, after its tests pass.
- Restyle the desktop app with the same colours, type and mascot. Interface text is now entirely in English.
- Add **Reject** next to **Approve and run** for every route that waits for review. It cancels the session through the existing stop endpoint; nothing is dispatched.
- Show that the bundled backend is starting, instead of asking an installed app's user for a token.
- Describe the five lenses and the current interface rules in `docs/architecture/WORKFIELD.md`.

**Verification:** the site and the desktop interface were tested in Chromium on Linux, the interface against a simulated backend. Neither the new look nor the WebGL scene has been checked on Windows 10/11 hardware or with a real GPU.
