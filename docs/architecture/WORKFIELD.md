# Piko Workfield, the interface contract

The interface is not a chatbot wrapper. Piko is an operator whose actions need
human-legible boundaries. The Workfield is organised around intent, a route to
approve and the evidence of what happened, rather than chat messages, KPI
widgets or decorative agent chatter.

![The Workfield waiting for an approval](../images/workfield.webp)

## The five lenses

1. **Workfield.** A written goal is bound to exactly one approved window. Piko
   writes a route and waits for explicit review. Each action is paired with an
   expected observable outcome. A waiting route can be approved or rejected;
   rejecting it cancels the session before anything is dispatched. "What
   happened" records backend events, not model-generated progress claims. The
   user can request a single authorized screen capture, pause or stop.
2. **Demonstrate.** The recording boundary is always visible: which
   application, for how long, and whether Piko is recording now. It records
   screenshots, UIA snapshots and permitted click, scroll and special-key
   events, never raw typed characters. Inferred steps stay tentative until the
   user corrects them. No simulated learning progress.
3. **Library.** Real local Skill metadata. Unverified drafts are labeled as
   drafts; they do not become "learned" merely by being saved.
4. **Coach.** Advice about one approved game window, analysed locally. It has
   no controls that act on the game.
5. **System.** Local model setup, runtime status, installed Ollama models and
   permissions, reported only when the backend returns data.

## Interaction and visual language

The look follows the [brand guide](../../brand/README.md): a desk at night, one
lamp, and a small jelly robot with a red button on its head.

- **Three things never move:** the emergency stop at the top right, the state
  of the session in words next to the page title, and the five steps (Observe,
  Plan, Review, Execute, Verify) at the bottom with the current one lit.
- **Paper means "this needs your approval".** Only a route with real actions is
  drawn on paper, as one big jar label. Everything else sits directly on the
  dark background.
- **Red means stop,** and nothing else. A verified step gets a tick in ink, not
  a green badge.
- **Honey is the one thing to press.** There is one primary button at a time;
  while a route waits for review, the button that would replace it steps back.
- **Piko's gestures come from the session state,** never from a timer: one hand
  up while it waits, both hands up when it has failed, asleep in the dark when
  the backend does not answer. `src/PikoGlyph.tsx` lists every pose.
- Italic means "this is a literal name the program uses": selectors, keys,
  executables, event types. It is also the voice of side notes.
- Consent sentences are complete and are not shortened to fit a layout.
- No pre-filled tasks, simulated screenshots, invented performance metrics,
  fake model lists, unimplemented send controls or arbitrary success banners.
- All primary controls call documented loopback API operations. Each can report
  a real error. Capture is *on demand*; it does not poll or persist frames.
- Buttons say exactly what happens. Text is in English and in sentence case.
- The layout goes from three columns to one, down to the 390 by 280 minimum
  window. Keyboard focus is always visible, the picker keeps the focus inside
  itself and closes with Escape, and reduced motion is respected.

## The token

In development the user pastes the token printed by `piko serve`. It is kept in
React memory only and cleared on disconnection; the frontend does not persist it
to disk. In an installed release the Tauri shell starts the bundled backend on a
random loopback port and hands the token over through local IPC. The first
screen says that Piko is waking up until the backend answers. The packed backend
is two processes, one that unpacks and Python itself: closing the window ends
both.

## Architecture of UI code

- `src/types.ts`: typed structures mirroring Pydantic responses.
- `src/client.ts`: authenticated same-device client, structured HTTP errors.
- `src/App.tsx`: control logic and the five lenses.
- `src/ApplicationPicker.tsx`: open windows, installed applications, one-shot
  click-to-pick.
- `src/TeachStepEditor.tsx`: guided correction of a demonstration.
- `src/PikoGlyph.tsx`: the mascot as SVG. Same outline as the logo.
- `src/styles.css`: the visual system.
- `src/brand/`: colours, wordmark, typeface and the first-screen picture,
  written by `brand/tools/build.mjs`. The app never loads anything from the
  network.
- `src-tauri`: minimal Windows wrapper with window-only capabilities.

The app does not silently download or install Python, Ollama or any model:
first-run setup needs explicit consent.

## Verification boundary

Python API tests cover token authorization and an opt-in screenshot request. CI
type-checks and bundles the interface, builds the installer on Windows and
launches the installed app on a hosted Windows Server runner. That does not
certify the look or the behaviour on clean Windows 10/11 machines, at unusual
DPI settings or with a real model. No screenshot streaming, production chat or
procedural induction are claimed.

### Evidence lens

Select **Locate on snapshot** on any planned action after taking an authorized
capture. If Windows UI Automation reported a bounding rectangle for that action's
selector, Piko projects it onto the captured screenshot. The projection is
read-only: it never invents action coordinates, dispatches input or authorizes
an action. Missing/ambiguous coordinates produce a visible diagnostic. This
projection is an aid to review, not proof of current target location; a fresh
UIA observation still gates actual execution. DPI and mixed-monitor alignment
must be tested on Windows hardware before relying on precise outlines.
