"""Verification requires a fresh observation of the expected semantic UI state."""
from piko.contracts import ActionKind, Expectation, Observation


def verify(expectation: Expectation, observation: Observation) -> tuple[bool, str]:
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
        result = element.value == expectation.value or element.name == expectation.value
    elif expectation.property == "text_contains":
        result = str(expectation.value) in (element.value or element.name)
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
    if action_kind != ActionKind.WAIT and verify(expectation, before)[0]:
        return False, "Expected state already held before dispatch; no transition proven"
    return verify(expectation, after)
