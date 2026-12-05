# M3 / Perception

M3 combines existing scoped Windows UI Automation, local Ollama vision
descriptions and an optional Tesseract OCR channel (`PIKO_ENABLE_OCR=1`).
It intentionally does **not** expand the actionable target surface.

- UIA is the only source of executable `automation_id` selectors.
- OCR and vision summaries are untrusted ephemeral model context.
- The OCR executable runs as a subprocess with an argument array, no shell,
  a four-second timeout, an input-size limit and a 1,000-character output cap.
- Screenshots are still consent-gated, window-bound and never persisted here.
- No recognition of password-bearing windows; no guessed pixel clicks.
- Fresh visual summaries are generated after adaptive navigation, fixing the
  previous stale first-frame assumption.

Limitations: optional Tesseract is not bundled or installed by Piko. OCR may
fail or misread GPU-rendered, covered or protected windows. No visual grounding
or independent visual success verification is claimed. Native acceptance is
needed before promoting this beyond experimental.
