# M4 – Repeatable benchmark harness

`python -m benchmarks.run --repeats 5 --output benchmark.json --assert-contracts`

This benchmark is a controlled regression **fixture**, not a comparison with
ChatGPT, Claude, real Windows apps or Ollama performance. It drives the actual
Agent state machine against a deterministic fake desktop. Each iteration
measures task outcome, verified actions, native-input dispatches, distinct
approval boundaries, action evidence and duration.

Five scenarios: successful fixed plan; already-satisfied target (no redundant
click); revoked grant (no click); changed authorized HWND (no click); adaptive
navigation requiring two separate route reviews.

A CI run checks that all scenarios meet their fail-closed contracts.
Real Windows acceptance remains in `tests/windows` and is a distinct job.
Real local-model acceptance remains in `tests/real` and is a distinct gate.
Do not present mocked benchmark pass rates or millisecond timings as
end-user success rates.

Before declaring Piko production ready: create a corpus of actual WinForms,
Notepad and browser tasks and record real success/latency/false-positive rates
on clean Windows 10 and Windows 11 machines.

## Native Windows measurement

On a controlled interactive Windows desktop with WinForms/Piko's Windows
dependencies installed:

`PIKO_GUI_SMOKE=1 python -m benchmarks.windows --repeats 2 --output windows-m4.json --assert-contracts`

This launches the repository's known WinForms testbench, interacts through the
actual Windows UI Automation bridge, applies reviewed typed actions and
collects end-state proof and timing. It uses a **deterministic planner**, not
real Ollama reasoning. Every run starts a fresh window and closes it.
The CI Windows GUI job runs two iterations and attaches sanitized JSON results.
Hosted Windows is **not** clean Windows 10/11 acceptance.
