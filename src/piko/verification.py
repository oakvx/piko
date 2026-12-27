"""Verification requires a fresh observation of the expected semantic UI state."""
from piko.contracts import ActionKind, Expectation, Observation
from piko.planning import tidy


def _digits(text: str) -> str:
    """1.250,5 and 1,250.5 are the same number on two computers."""
    return "".join(c for c in text if c in "0123456789").lstrip("0") or "0"


def _picture(observation: Observation, automation_id: str) -> object:
    """Everything Windows reports about one control, or about the whole window."""
    controls = [(e.automation_id, e.name, tidy(e.value or ""), e.enabled, e.state)
                for e in observation.elements
                if not e.is_password and automation_id in {"@window", e.automation_id}]
    if automation_id == "@window":
        return observation.window_title, sorted(controls, key=repr)
    return sorted(controls, key=repr)


def verify(expectation: Expectation, observation: Observation) -> tuple[bool, str]:
    if expectation.property == "changed":
        # One snapshot cannot show a change. verify_transition compares two.
        return False, "A change needs the window from before the action"
    if expectation.property == "window_title_changed":
        changed = observation.window_title != expectation.value
        return changed, ("Window title changed" if changed else "Window title did not change")
    matches = [e for e in observation.elements if e.automation_id == expectation.automation_id]
    if len(matches) != 1:
        return False, f"Verification UIA target is ambiguous or unavailable ({len(matches)} matches)"
    element = matches[0]
    if expectation.property == "exists":
        return True, "UI element observed"
    if expectation.property == "enabled":
        result = element.enabled == expectation.value
    elif expectation.property == "text_equals":
        wanted = tidy(str(expectation.value))
        result = wanted in {tidy(element.value or ""), element.name}
    elif expectation.property == "shows_number":
        shown = element.value or element.name
        result = (any(c in "0123456789" for c in shown)
                  and _digits(shown) == _digits(str(expectation.value)))
    elif expectation.property == "text_contains":
        result = tidy(str(expectation.value)) in tidy(element.value or element.name)
    else:
        return False, "Unsupported verification property"
    return result, "Observed expected state" if result else "UI state did not match expectation"


def verify_transition(expectation: Expectation, before: Observation, after: Observation,
                      *, action_kind: ActionKind) -> tuple[bool, str]:
    """Distinguish a satisfied condition from evidence of an action outcome.

    WAIT observes a condition and need not change it. Input actions require a
    previously unsatisfied expectation to become true in the reviewed window.
    This is evidence of a state transition, not proof of causal attribution.
    """
    if (before.executable.casefold(), before.process_id, before.window_handle,
            before.process_started_at) != (after.executable.casefold(), after.process_id,
                                           after.window_handle, after.process_started_at):
        return False, "Observation window identity changed"
    if expectation.property == "changed":
        # Evidence that something in the reviewed window answered the input. It does
        # not say what caused it, so the control or title that changed stays visible
        # to the person in the window itself.
        if action_kind == ActionKind.WAIT:
            return False, "Waiting needs a concrete condition"
        was = _picture(before, expectation.automation_id)
        now = _picture(after, expectation.automation_id)
        if was != now:
            return True, "The window answered"
        return False, "nothing I can read in the window changed"
    if expectation.property == "structure_changed":
        # A navigation checkpoint only: a new unique semantic control must
        # appear. Value changes, duplicate selectors and ordering do not count.
        if action_kind != ActionKind.CLICK:
            return False, "Structure checks are restricted to navigation clicks"
        from collections import Counter
        previous = {e.automation_id for e in before.elements if not e.is_password}
        counts = Counter(e.automation_id for e in after.elements if not e.is_password)
        changed = any(key and count == 1 and key not in previous for key, count in counts.items())
        return changed, "New UI control observed" if changed else "No new unique UI control observed"
    if expectation.property == "window_title_changed":
        if before.window_title != expectation.value:
            return False, "Window title reference was stale before the action"
    elif sum(e.automation_id == expectation.automation_id for e in before.elements) > 1:
        return False, "Verification target was ambiguous before the action"
    # In "5 + 5" the display says 5 before and after the second digit. The number on it is
    # what matters, and the step that ends the sum still has to change something.
    if (action_kind != ActionKind.WAIT and expectation.property != "shows_number"
            and verify(expectation, before)[0]):
        return False, "Expected state already held before dispatch; no transition proven"
    return verify(expectation, after)
