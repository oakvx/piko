"""Regression coverage for action outcome evidence."""
import pytest

from piko.contracts import ActionKind, Expectation, Observation, UIElement
from piko.verification import verify_transition


def observation(*elements, title="Demo", pid=10):
    return Observation(window_title=title, executable="demo.exe", process_id=pid,
                       elements=list(elements))


@pytest.mark.parametrize("prop,value", [
    ("exists", None), ("enabled", True), ("text_equals", "Saved"),
    ("text_contains", "Sav"),
])
def test_preexisting_condition_is_not_input_outcome(prop, value):
    before = observation(UIElement(automation_id="Status", value="Saved"))
    expected = Expectation(automation_id="Status", property=prop, value=value)
    assert not verify_transition(expected, before, before,
                                 action_kind=ActionKind.CLICK)[0]
    assert verify_transition(expected, before, before,
                             action_kind=ActionKind.WAIT)[0]


def test_new_element_is_evidence():
    expected = Expectation(automation_id="Status", property="exists")
    assert verify_transition(expected, observation(),
                             observation(UIElement(automation_id="Status")),
                             action_kind=ActionKind.CLICK)[0]


def test_changed_value_is_evidence():
    expected = Expectation(automation_id="Status", property="text_equals", value="Saved")
    assert verify_transition(expected,
                             observation(UIElement(automation_id="Status", value="Pending")),
                             observation(UIElement(automation_id="Status", value="Saved")),
                             action_kind=ActionKind.CLICK)[0]


def test_stale_title_reference_is_not_evidence():
    expected = Expectation(automation_id="@window", property="window_title_changed", value="Old")
    assert not verify_transition(expected, observation(title="New"), observation(title="New"),
                                 action_kind=ActionKind.HOTKEY)[0]
    assert verify_transition(expected, observation(title="Old"), observation(title="New"),
                             action_kind=ActionKind.HOTKEY)[0]


def test_ambiguous_baseline_and_changed_process_fail_closed():
    expected = Expectation(automation_id="Status", property="exists")
    element = UIElement(automation_id="Status")
    after = observation(element)
    assert not verify_transition(expected, observation(element, element), after,
                                 action_kind=ActionKind.CLICK)[0]
    assert not verify_transition(expected, observation(pid=11), after,
                                 action_kind=ActionKind.CLICK)[0]
