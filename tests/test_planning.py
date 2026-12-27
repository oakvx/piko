"""What Piko offers to the local model, and what it accepts as proof."""
import pytest

from piko.contracts import Expectation, Observation, UIElement
from piko.planning import (ALREADY_DONE, MAX_LISTED, PlanningError, WireAnswer, build_plan, invalid_reason,
                           list_controls, prompt)
from piko.verification import verify, verify_transition


def window(*elements: UIElement, title: str = "Demo") -> Observation:
    return Observation(window_title=title, executable="demo.exe", process_id=3, window_handle=7,
                       process_started_at=1.0, elements=list(elements))


def field(key="Name", value="", kind="Edit", **more) -> UIElement:
    return UIElement(automation_id=key, name=key, control_type=kind, value=value, **more)


def route(objective: str, observation: Observation, *steps: dict, finished=True):
    listing = list_controls(objective, observation)
    return build_plan(objective, WireAnswer(summary="ok", steps=list(steps), finished=finished), listing)


def test_labels_can_be_read_but_not_clicked():
    listing = list_controls("save", window(
        field("Status", "Waiting", "Text"), field("Save", None, "Button"),
        field("Close", None, "Button"), field("Off", None, "Button", enabled=False)))
    assert [e.automation_id for e in listing.controls.values()] == ["Save"]
    assert "Waiting" in listing.text and "Off" not in listing.text


def test_controls_that_share_an_identity_are_not_offered():
    listing = list_controls("delete", window(field("Row", None, "Button"), field("Row", None, "Button"),
                                             field("Add", None, "Button")))
    assert [e.automation_id for e in listing.controls.values()] == ["Add"]


def test_long_page_keeps_the_fields_and_what_the_goal_names():
    links = [UIElement(automation_id=f"l{i}", name=f"Story {i}", control_type="Hyperlink")
             for i in range(400)]
    wanted = UIElement(automation_id="tickets", name="Biglietti del museo", control_type="Hyperlink")
    listing = list_controls("apri i biglietti", window(*links, wanted, field("Search")))
    names = {e.automation_id for e in listing.controls.values()}
    assert len(names) == MAX_LISTED and {"tickets", "Search"} <= names
    assert len(prompt("apri i biglietti", window(), listing)[1]["content"]) < 6000


def test_text_area_is_added_to_and_a_field_is_filled():
    notes = field("Text", "old line\r\n", "Document", editable=True)
    action = route("write hello", window(notes), {"do": "type", "on": "Text", "text": "hello"}).actions[0]
    assert (action.mode, action.expected.property, action.expected.value) == (
        "append", "text_contains", "hello")
    action = route("Ada", window(field(value="Bob")), {"do": "type", "on": "Name", "text": "Ada"}).actions[0]
    assert action.mode == "replace"


def test_words_that_were_there_before_do_not_count_as_proof():
    before = window(field("Text", "ciao", "Document", editable=True))
    action = route("write ciao", before, {"do": "type", "on": "Text", "text": "ciao"}).actions[0]
    assert not verify(action.expected, before)[0]
    after = window(field("Text", "ciao\rciao\r", "Document", editable=True))
    assert verify_transition(action.expected, before, after, action_kind=action.kind)[0]


def test_nothing_to_do_is_not_a_route():
    with pytest.raises(PlanningError) as error:
        route("Ada", window(field(value="Ada")), {"do": "type", "on": "Name", "text": "Ada"})
    assert str(error.value) == ALREADY_DONE


def test_enter_remembers_its_field_and_a_switch_answers_for_itself():
    page = window(field("Search"), UIElement(automation_id="wifi", name="Wi-Fi",
                                             control_type="Button", state="off"))
    typing, enter, switch = route("x", page, {"do": "type", "on": "Search", "text": "x"},
                                  {"do": "press", "key": "enter"}, {"do": "click", "on": "Wi-Fi"}).actions
    assert enter.automation_id == "Search" and enter.keys == ["enter"]
    assert switch.expected.automation_id == "wifi"


def test_change_needs_two_different_looks_at_the_same_window():
    expected = Expectation(automation_id="@window", property="changed")
    before = window(field("Result", "0", "Text"), field("Clock", "9:00", "Text"))
    assert not verify(expected, before)[0]
    compare = lambda after: verify_transition(expected, before, after, action_kind="ui.click")[0]  # noqa: E731
    assert not compare(before.model_copy(deep=True))
    # Moving on the screen and reading order are not an answer.
    moved = window(field("Clock", "9:00", "Text"), field("Result", "0", "Text", bounds=(1, 2, 3, 4)))
    assert not compare(moved)
    assert compare(window(field("Result", "7", "Text"), field("Clock", "9:00", "Text")))
    assert compare(before.model_copy(update={"window_title": "Demo*"}))
    assert not compare(before.model_copy(update={"process_id": 4, "window_title": "Demo*"}))


def test_change_in_one_control_ignores_the_others():
    expected = Expectation(automation_id="wifi", property="changed")
    def page(state, clock):
        return window(UIElement(automation_id="wifi", control_type="Button", state=state),
                      field("Clock", clock, "Text"))
    assert not verify_transition(expected, page("off", "1"), page("off", "2"), action_kind="ui.click")[0]
    assert verify_transition(expected, page("off", "1"), page("on", "1"), action_kind="ui.click")[0]


def test_a_calculator_takes_whole_numbers_and_presses_each_digit():
    words = "zero one two three four five six seven eight nine".split()
    calculator = window(*[UIElement(automation_id=f"num{i}Button", name=word, control_type="Button")
                          for i, word in enumerate(words)],
                        UIElement(automation_id="multiplyButton", name="Multiply by", control_type="Button"),
                        UIElement(automation_id="equalButton", name="Equals", control_type="Button"))
    listing = list_controls("12 times 30", calculator)
    assert "num1Button" not in {e.automation_id for e in listing.controls.values()}
    pad = listing.keypad_name
    actions = route("12 times 30", calculator, {"do": "type", "on": pad, "text": "12"},
                    {"do": "click", "on": "Multiply by"}, {"do": "type", "on": pad, "text": "30"},
                    {"do": "click", "on": "Equals"}).actions
    assert [a.automation_id for a in actions] == [
        "num1Button", "num2Button", "multiplyButton", "num3Button", "num0Button", "equalButton"]
    answer = WireAnswer(steps=[{"do": "type", "on": pad, "text": "12 times"}])
    assert invalid_reason(answer, listing)
    # Nine digits are not a number pad: they stay ordinary buttons.
    assert list_controls("x", window(*calculator.elements[1:])).keypad_name is None


def test_the_same_digit_twice_is_checked_on_the_display():
    """In 5 + 5 the display says 5 before and after the second digit."""
    digits = [UIElement(automation_id=f"num{i}Button", name=str(i), control_type="Button") for i in range(10)]
    plus = UIElement(automation_id="plusButton", name="Plus", control_type="Button")
    def calculator(shown):
        return window(*digits, plus, UIElement(automation_id="CalculatorResults",
                                               name=f"Display is {shown}", control_type="Text"))
    pad = list_controls("5 + 5", calculator("0")).keypad_name
    five = route("5", calculator("5"), {"do": "type", "on": pad, "text": "5"}).actions[0]
    assert (five.expected.property, five.expected.value, five.label) == ("shows_number", "5", "5")
    check = lambda shown: verify_transition(five.expected, calculator("5"), calculator(shown), action_kind="ui.click")[0]  # noqa: E731
    assert check("5") and not check("55") and not check("0")
    big = Expectation(automation_id="CalculatorResults", property="shows_number", value="1250.5")
    assert verify(big, calculator("1.250,5"))[0] and verify(big, calculator("1,250.5"))[0]


def test_search_fields_tell_the_model_to_press_enter():
    listing = list_controls("cerca", window(
        UIElement(automation_id="urlbar-input", name="Inserisci l'indirizzo", control_type="Edit"),
        field("Name")))
    first, second = listing.text.splitlines()
    assert "press enter" in first and "press enter" not in second


def test_two_buttons_with_one_name_are_told_apart_and_quotes_do_no_harm():
    listing = list_controls("delete", window(
        UIElement(automation_id="d1", name="Delete", control_type="Button"),
        UIElement(automation_id="d2", name="Delete", control_type="Button"),
        UIElement(automation_id="q", name='Open "C:\\x"\nnow', control_type="Button")))
    assert list(listing.controls) == ["Delete", "Delete (2)", "Open 'C:/x' now"]
    assert all(f'"{name}"' in listing.text for name in listing.controls)


def test_a_closed_menu_ends_the_part_that_can_be_planned():
    menu = window(UIElement(automation_id="File", name="File", control_type="MenuItem", state="closed"),
                  field("Save", None, "Button"))
    plan = route("save", menu, {"do": "click", "on": "File"}, {"do": "click", "on": "File"},
                 {"do": "click", "on": "Save"})
    assert [a.automation_id for a in plan.actions] == ["File"] and plan.continues


def test_a_page_of_text_that_windows_calls_a_field_is_never_replaced():
    for element in (UIElement(automation_id="15", name="Text Editor", control_type="Edit",
                              value="Dear Anna", editable=True, multiline=True),
                    UIElement(automation_id="15", name="Text Editor", control_type="Edit",
                              value="Dear Anna\r\nhello", editable=True)):
        action = route("add bye", window(element),
                       {"do": "type", "on": "Text Editor", "text": "bye"}).actions[0]
        assert action.mode == "append"


def test_a_click_on_the_field_just_filled_means_enter_only_in_a_search_field():
    fields = window(UIElement(automation_id="q", name="Search mail", control_type="Edit", value=""),
                    UIElement(automation_id="n", name="Name", control_type="Edit", value=""))
    plan = route("find it", fields, {"do": "type", "on": "Search mail", "text": "invoice"},
                 {"do": "click", "on": "Search mail"}, {"do": "type", "on": "Name", "text": "Anna"},
                 {"do": "click", "on": "Name"})
    assert [(a.kind.value, a.automation_id) for a in plan.actions] == [
        ("ui.set_text", "q"), ("keyboard.hotkey", "q"), ("ui.set_text", "n")]


@pytest.mark.parametrize(("goal", "offered"), [
    ("write to Anna, do not send it", False), ("open the last message", False),
    ("discard this draft", True), ("butta via la bozza", True), ("elimina il messaggio", True)])
def test_controls_that_throw_away_are_offered_only_when_asked(goal, offered):
    for name in ("Discard", "Delete message", "Elimina"):
        listing = list_controls(goal, window(field(name, None, "Button"), field("Send", None, "Button")))
        assert (name in listing.controls) is offered and "Send" in listing.controls


def test_a_tab_that_is_open_already_is_not_pressed_again():
    tabs = window(field("Alarm", None, "TabItem", state="selected"), field("7:00", None, "CheckBox", state="off"))
    both = route("turn it on", tabs, {"do": "click", "on": "7:00"}, {"do": "click", "on": "Alarm"})
    assert [a.automation_id for a in both.actions] == ["7:00"]
    with pytest.raises(PlanningError, match="already"):
        route("go to the alarm", tabs, {"do": "click", "on": "Alarm"})


def test_a_sum_without_one_of_its_numbers_is_asked_again():
    pad = window(*(UIElement(automation_id=f"num{n}Button", name=str(n), control_type="Button") for n in range(10)),
                 UIElement(automation_id="divideButton", name="Divide by", control_type="Button"),
                 UIElement(automation_id="equalButton", name="Equals", control_type="Button"))
    listing = list_controls("144 / 12", pad)

    def answer(*numbers):
        steps = [{"do": "type", "on": listing.keypad_name, "text": n} for n in numbers]
        return WireAnswer(summary="ok", steps=[*steps, {"do": "click", "on": "Equals"}], finished=True)
    assert "number" in invalid_reason(answer("12"), listing, "144 / 12")
    assert invalid_reason(answer("144", "12"), listing, "144 / 12") is None
    assert invalid_reason(answer("12"), listing) is None
