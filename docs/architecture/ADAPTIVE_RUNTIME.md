# Experimental adaptive runtime (M2)

Standard plans and imported Skills keep their existing reviewed fixed-route behavior.
Adaptive mode is opt-in in Workfield or via `POST /sessions` with `adaptive: true`.

- The original objective and HWND/PID/process-start identity stay pinned.
- The model receives fresh semantic observations and the count of verified steps.
- Each proposal contains exactly one typed action and an explicit continuation flag.
- A navigation click may use `@window / structure_changed` only as an intermediate checkpoint; a newly appearing unique UIA selector is required.
- The executor independently validates selectors, grants, action kind, and the window before dispatch.
- Each proposal has a monotonically increasing route revision. To execute it, send `{"route_revision": n}` to the existing execute endpoint. Stale approvals are rejected. The desktop checkbox is bound to the displayed revision.
- After verification, or if a reviewed selector becomes unavailable/ambiguous or its expected outcome is already present **before** dispatch, the runtime may propose a replacement. No new action is dispatched until explicitly approved.
- Dispatch timeouts and unverified outcomes remain terminal: no blind retries. Cancellation is checked after inference and before dispatch. Eight reviews maximum; inference is time-bounded.
- SQLite stores sanitized route revision and action evidence, not generated plans or screenshot data. Restart does not resume a session.
- Adaptive fragments are not reusable Skills.

## Limitations

This is incremental reviewed planning, not unattended autonomy. The continuation flag is a model proposal, not independent proof of objective completion. The final action still needs a meaningful observable transition (or wait condition). Separate HWND dialogs and multiple applications are out of scope. The structural checkpoint is not causal proof. Native Windows and real local-model acceptance remain necessary.
