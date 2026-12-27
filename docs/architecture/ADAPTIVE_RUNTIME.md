# Experimental adaptive runtime (M2)

Imported Skills keep their reviewed fixed-route behavior. A standard plan is fixed too, unless it says that
a menu, dialog or page must open first (`continues`): after its last verified step Piko looks again, writes
the next part and waits for a new, revision-specific approval.
Adaptive mode is opt-in in Workfield or via `POST /sessions` with `adaptive: true`.

- The original objective and HWND/PID/process-start identity stay pinned.
- The model receives fresh semantic observations and the count of verified steps.
- Each proposal contains exactly one typed action and an explicit continuation flag.
- A navigation click may use `@window / structure_changed` only as an intermediate checkpoint; a newly appearing unique UIA selector is required.
- The executor independently validates selectors, grants, action kind, and the window before dispatch.
- Each proposal has a monotonically increasing route revision. To execute it, send `{"route_revision": n}` to the existing execute endpoint. Stale approvals are rejected. The desktop button sends the revision it displays, and works only after that revision has been visible for a moment.
- After verification, or if a reviewed selector becomes unavailable/ambiguous or its expected outcome is already present **before** dispatch, the runtime may propose a replacement. No new action is dispatched until explicitly approved.
- Dispatch timeouts and unverified outcomes remain terminal: no blind retries. Cancellation is checked after inference and before dispatch. Eight reviews maximum; inference is time-bounded.
- SQLite stores sanitized route revision and action evidence, not generated plans or screenshot data. Restart does not resume a session.
- Adaptive fragments are not reusable Skills.

## Limitations

This is incremental reviewed planning, not unattended autonomy. The continuation flag is a model proposal, not independent proof of objective completion. The final action still needs a meaningful observable transition (or wait condition). Dialogs owned by the reviewed window are part of it; other windows and multiple applications are out of scope. The structural checkpoint is not causal proof. Native Windows and real local-model acceptance remain necessary.
