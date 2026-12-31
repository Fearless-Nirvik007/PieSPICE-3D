"""Structural checks independent of ngspice, the editor and the component library."""

import json
from dataclasses import FrozenInstanceError, replace
from uuid import UUID

import pytest

from core.circuit import (
    Circuit,
    Component,
    Junction,
    Layer,
    ModelError,
    Net,
    Parameter,
    Terminal,
    Via,
    Wire,
)


@pytest.fixture
def stack() -> Circuit:
    """Three coincident contacts, with a via touching only the outer planes."""
    layers = tuple(Layer(name=f"Plane {i}", z=5 * i) for i in range(3))
    contacts = tuple(Junction(layer_id=layer.id, x=3, y=-2) for layer in layers)
    part = Component(
        reference="X1",
        kind="test.two_pin",
        layer_id=layers[0].id,
        x=1,
        y=-2,
        terminals=(Terminal(name="first"), Terminal(name="second")),
        parameters=(Parameter(name="value", value_si=10_000, unit="ohm"),),
    )
    return Circuit(
        layers=layers,
        components=(part,),
        junctions=contacts,
        wires=(Wire(start_id=part.terminals[1].id, end_id=contacts[0].id),),
        vias=(Via(junction_ids=(contacts[0].id, contacts[2].id)),),
        nets=(Net(name="MID", anchor_id=contacts[0].id),),
    )


def test_one_layer_and_three_layers_use_the_same_model(stack):
    simple = Circuit(layers=(stack.layers[0],), components=stack.components)
    for circuit in (simple, stack):
        raw = circuit.to_json()
        assert json.loads(raw)["schema_version"] == 1
        restored = Circuit.from_json(raw)
        assert restored == circuit
        assert restored.revision == circuit.revision
        assert restored.to_json() == raw
        assert UUID(restored.id).version == 4
    assert not simple.wires and not simple.vias and not simple.nets


def test_only_explicit_contacts_participate(stack):
    lower, middle, upper = stack.junctions
    assert lower.x == middle.x == upper.x
    assert lower.y == middle.y == upper.y
    assert len({lower.id, middle.id, upper.id}) == 3
    assert stack.vias[0].junction_ids == (lower.id, upper.id)
    assert stack.nets[0].anchor_id == lower.id
    separated = replace(stack, vias=())
    assert separated.junctions == stack.junctions
    assert separated.wires == stack.wires
    assert separated.revision != stack.revision
    restored = Circuit.from_json(separated.to_json())
    assert restored.vias == ()


def test_edit_preserves_references_and_does_not_mutate_prior_revision(stack):
    original = stack.revision
    part = stack.components[0]
    moved = replace(part, x=-7, y=0, rotation_deg=90, reference="X17")
    changed = replace(stack, components=(moved,))
    assert changed.id == stack.id
    assert moved.id == part.id
    assert changed.wires[0].start_id == moved.terminals[1].id
    assert changed.wires[0].id == stack.wires[0].id
    renamed = replace(stack.layers[0], name="Read plane")
    branch = replace(stack, layers=(renamed, *stack.layers[1:]))
    assert renamed.id == branch.components[0].layer_id
    assert len({original, changed.revision, branch.revision}) == 3
    assert stack.revision == original
    assert part.x == 1
    with pytest.raises(FrozenInstanceError):
        part.x = 7


def test_replacement_with_same_display_name_gets_a_new_identity(stack):
    part = stack.components[0]
    fresh = Component(
        reference=part.reference,
        kind=part.kind,
        layer_id=part.layer_id,
        x=part.x,
        y=part.y,
        terminals=tuple(Terminal(name=t.name) for t in part.terminals),
    )
    assert fresh.id != part.id
    with pytest.raises(ModelError, match="Unknown terminal"):
        replace(stack, components=(fresh,))
    assert replace(stack, components=(fresh,), wires=()).revision != stack.revision


def test_order_and_si_value_changes_are_distinguished(stack):
    part = stack.components[0]
    value = part.parameters[0]
    swapped = replace(part, terminals=part.terminals[::-1])
    adjusted = replace(part, parameters=(replace(value, value_si=30_000),))
    assert replace(stack, components=(swapped,)).revision != stack.revision
    assert replace(stack, components=(adjusted,)).revision != stack.revision
    assert stack.components[0].parameters[0].unit == "ohm"
    via = stack.vias[0]
    reordered = replace(
        stack,
        layers=stack.layers[::-1],
        junctions=stack.junctions[::-1],
        vias=(replace(via, junction_ids=via.junction_ids[::-1]),),
    )
    assert reordered.revision == stack.revision
    assert Circuit.from_json(reordered.to_json()) == reordered


def test_duplicate_ids_between_record_types_and_nested_terminals_are_rejected(stack):
    part = stack.components[0]
    for taken in (stack.id, part.id, part.terminals[1].id, stack.nets[0].id):
        with pytest.raises(ModelError, match="Duplicate identifier"):
            replace(stack, wires=(replace(stack.wires[0], id=taken),))


def test_wrong_endpoint_types_and_layer_removal_fail_atomically(stack):
    part = stack.components[0]
    with pytest.raises(ModelError, match="Unknown layer"):
        replace(stack, layers=stack.layers[1:])
    with pytest.raises(ModelError, match="Unknown terminal or junction"):
        replace(stack, nets=(replace(stack.nets[0], anchor_id=part.id),))
    with pytest.raises(ModelError, match="one layer"):
        replace(stack, wires=(replace(stack.wires[0], end_id=stack.junctions[1].id),))
    with pytest.raises(ModelError, match="distinct endpoints"):
        replace(stack, wires=(replace(stack.wires[0], end_id=part.terminals[1].id),))
    assert stack.wires[0].end_id == stack.junctions[0].id


def test_via_rejects_missing_duplicate_misaligned_and_wrong_kind_contacts(stack):
    a, b, c = stack.junctions
    for ids in ((a.id,), (a.id, a.id), (a.id, stack.components[0].terminals[0].id)):
        with pytest.raises(ModelError, match="via"):
            replace(stack, vias=(Via(junction_ids=ids),))
    with pytest.raises(ModelError, match="matching XY"):
        replace(stack, junctions=(a, b, replace(c, x=4)))
    with pytest.raises(ModelError, match="contact layer"):
        replace(stack, junctions=(a, b, replace(c, layer_id=a.layer_id)))


@pytest.mark.parametrize("value", [True, "10k", None, float("nan"), float("inf"), 2**53])
def test_rejects_ambiguous_or_nonfinite_quantities(value):
    with pytest.raises(ModelError, match="SI value"):
        Parameter(name="value", value_si=value, unit="ohm")


def test_units_are_explicit_and_unscaled():
    with pytest.raises(ModelError, match="SI unit"):
        Parameter(name="value", value_si=10, unit="kOhm")
    assert Parameter(name="dc", value_si=-0.2, unit="V").value_si == -0.2


@pytest.mark.parametrize("token", ["1e-999", "-2.5E-950", "1e999", "NaN", "Infinity"])
def test_exchange_rejects_silent_underflow_and_nonfinite_numbers(stack, token):
    payload = stack.to_json().replace('"value_si":10000.0', '"value_si":' + token)
    with pytest.raises(ModelError, match="floating-point range"):
        Circuit.from_json(payload)


def test_zero_with_exponent_remains_a_valid_quantity(stack):
    payload = stack.to_json().replace('"value_si":10000.0', '"value_si":0.0e-999')
    assert Circuit.from_json(payload).components[0].parameters[0].value_si == 0.0


@pytest.mark.parametrize(
    ("field", "bad"),
    [
        ("schema_version", 2),
        ("schema_version", True),
        ("id", "L1"),
        ("id", None),
        ("layers", []),
        ("nets", {}),
        ("components", [None]),
    ],
)
def test_rejects_bad_payloads(stack, field, bad):
    data = json.loads(stack.to_json())
    data[field] = bad
    with pytest.raises(ModelError):
        Circuit.from_json(json.dumps(data))


def test_json_never_invents_ids_or_silently_discards_fields(stack):
    data = json.loads(stack.to_json())
    del data["components"][0]["terminals"][0]["id"]
    with pytest.raises(ModelError, match="Terminal"):
        Circuit.from_json(json.dumps(data))
    with pytest.raises(ModelError, match="unexpected"):
        Circuit.from_json('{"camera":true,' + stack.to_json()[1:])
    with pytest.raises(ModelError, match="Duplicate JSON field"):
        Circuit.from_json('{"schema_version":2,' + stack.to_json()[1:])
    with pytest.raises(ModelError, match="Invalid circuit JSON"):
        Circuit.from_json("{")


@pytest.mark.parametrize(
    ("field", "bad"),
    [
        ("x", 0.5),
        ("y", True),
        ("rotation_deg", 45),
        ("rotation_deg", False),
        ("terminals", ()),
        ("parameters", []),
        ("kind", " "),
        ("reference", "X1\n"),
    ],
)
def test_invalid_component_records_are_rejected(stack, field, bad):
    part = replace(stack.components[0], **{field: bad})
    with pytest.raises(ModelError):
        replace(stack, components=(part,))


def test_ambiguous_names_and_heights_are_rejected(stack):
    a, b, c = stack.layers
    for layer in (replace(a, name=b.name.upper()), replace(a, z=b.z)):
        with pytest.raises(ModelError, match="Duplicate"):
            replace(stack, layers=(layer, b, c))
    part = stack.components[0]
    first, second = part.terminals
    repeated = replace(second, name=first.name.upper())
    for altered in (
        replace(part, terminals=(first, repeated)),
        replace(part, parameters=part.parameters * 2),
    ):
        with pytest.raises(ModelError, match="Duplicate"):
            replace(stack, components=(altered,))
