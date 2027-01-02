"""Built-in definitions, instance checks and circuit exchange."""

import json
from dataclasses import FrozenInstanceError, replace
from pathlib import Path

import pytest

from core.circuit import Circuit, Component, Layer, ModelError, Parameter, Terminal
from core.library import BUILTINS, _read_catalog, definition, validate_library

RESISTOR = "builtin.resistor.v1"
SOURCE = "builtin.dc_voltage.v1"
GROUND = "builtin.ground.v1"


@pytest.fixture
def layer():
    return Layer(name="Base", z=0)


def make(layer, kind, reference, **values):
    return definition(kind).create(
        reference=reference, layer_id=layer.id, x=2, y=-3, values_si=values
    )


def test_immutable_catalog_and_explicit_versions():
    with pytest.raises(TypeError):
        BUILTINS["new"] = definition(GROUND)
    with pytest.raises(FrozenInstanceError):
        definition(RESISTOR).parameters[0].unit = "V"
    with pytest.raises(ModelError, match="Unknown component kind"):
        definition("builtin.resistor.v2")


def test_fresh_instances_and_stable_terminals_on_exchange(layer):
    first = make(layer, RESISTOR, "R1", resistance=10_000)
    second = make(layer, RESISTOR, "R2", resistance=30_000)
    assert first.id != second.id
    assert len({t.id for t in first.terminals + second.terminals}) == 4
    assert tuple(t.name for t in first.terminals) == ("1", "2")
    assert first.parameters == (Parameter(name="resistance", value_si=10_000, unit="ohm"),)
    circuit = Circuit(layers=(layer,), components=(first, second))
    restored = Circuit.from_json(circuit.to_json())
    validate_library(restored)
    assert restored == circuit
    assert restored.revision == circuit.revision


@pytest.mark.parametrize("resistance", [0, -1, False, "1k", float("nan"), float("inf")])
def test_invalid_resistance(layer, resistance):
    with pytest.raises(ModelError):
        make(layer, RESISTOR, "R1", resistance=resistance)


@pytest.mark.parametrize("volts", [-0.2, 0, 0.2])
def test_voltage_polarity_and_signed_values(layer, volts):
    source = make(layer, SOURCE, "V1", dc=volts)
    assert tuple(t.name for t in source.terminals) == ("+", "-")
    assert source.parameters == (Parameter(name="dc", value_si=volts, unit="V"),)
    rotated = replace(source, rotation_deg=180)
    assert rotated.terminals == source.terminals
    validate_library(Circuit(layers=(layer,), components=(rotated,)))


def test_ground_is_a_single_reference_pin_on_any_layer(layer):
    upper = Layer(name="Upper", z=5)
    ground = make(upper, GROUND, "GND1")
    assert len(ground.terminals) == 1 and ground.terminals[0].name == "0"
    assert ground.parameters == ()
    circuit = Circuit(layers=(layer, upper), components=(ground,))
    validate_library(circuit)
    assert not circuit.vias and not circuit.wires and not circuit.nets


@pytest.mark.parametrize(
    ("kind", "inputs"),
    [(RESISTOR, {}), (SOURCE, {}), (SOURCE, {"dc": 1, "extra": 2}), (GROUND, {"dc": 0})],
)
def test_no_implicit_or_extra_values(layer, kind, inputs):
    with pytest.raises(ModelError, match="parameters"):
        make(layer, kind, "A1", **inputs)


@pytest.mark.parametrize(
    ("field", "value", "reason"),
    [
        ("unit", "V", "in ohm"),
        ("value_si", 0, "positive resistance"),
        ("value_si", -1, "positive resistance"),
        ("name", "dc", "unexpected parameters"),
    ],
)
def test_json_cannot_bypass_definition_checks(layer, field, value, reason):
    resistor = make(layer, RESISTOR, "R1", resistance=1)
    data = json.loads(Circuit(layers=(layer,), components=(resistor,)).to_json())
    data["components"][0]["parameters"][0][field] = value
    with pytest.raises(ModelError, match=reason):
        Circuit.from_json(json.dumps(data))


def test_reversed_or_missing_terminals_are_rejected(layer):
    source = make(layer, SOURCE, "V1", dc=1)
    for pins in (source.terminals[::-1], source.terminals[:1], (Terminal(name="x"),)):
        with pytest.raises(ModelError, match="ordered terminals"):
            Circuit(layers=(layer,), components=(replace(source, terminals=pins),))


def test_reserved_kinds_fail_closed_and_structural_fixtures_remain_supported(layer):
    custom = Component(
        reference="X1",
        kind="test.custom",
        layer_id=layer.id,
        x=0,
        y=0,
        terminals=(Terminal(name="A"),),
    )
    fixture = Circuit(layers=(layer,), components=(custom,))
    with pytest.raises(ModelError, match="Unknown component kind"):
        validate_library(fixture)
    with pytest.raises(ModelError, match="Unknown component kind"):
        replace(fixture, components=(replace(custom, kind="builtin.unknown.v1"),))


@pytest.mark.parametrize("fault", ["version", "duplicate", "pin", "unit", "domain", "missing"])
def test_invalid_catalog_cannot_replace_definitions(fault):
    path = Path(__file__).resolve().parents[1] / "models" / "components.json"
    catalog = json.loads(path.read_text(encoding="utf-8"))
    part = catalog["components"][0]
    if fault == "version":
        catalog["schema_version"] = 2
    elif fault == "duplicate":
        catalog["components"].append(part)
    elif fault == "pin":
        part["terminals"] = ["A", "a"]
    elif fault == "unit":
        part["parameters"][0]["unit"] = "kOhm"
    elif fault == "domain":
        part["parameters"][0]["domain"] = "unspecified"
    else:
        del part["parameters"]
    with pytest.raises(ModelError):
        _read_catalog(json.dumps(catalog))


@pytest.mark.parametrize(
    ("kind", "key", "ref", "unit"),
    [
        ("builtin.capacitor.v1", "capacitance", "C1", "F"),
        ("builtin.inductor.v1", "inductance", "L1", "H"),
    ],
)
def test_reactive_passives_require_positive_si_values(layer, kind, key, ref, unit):
    part = make(layer, kind, ref, **{key: 2.2e-9})
    assert [t.name for t in part.terminals] == ["1", "2"]
    assert part.parameters[0].unit == unit
    for invalid in [0, -1]:
        with pytest.raises(ModelError, match="positive"):
            make(layer, kind, ref, **{key: invalid})
    with pytest.raises(ModelError, match="requires"):
        Circuit(
            layers=(layer,),
            components=(replace(part, parameters=(replace(part.parameters[0], unit="V"),)),),
        )


@pytest.mark.parametrize(("symbol", "key"), [("cccs", "gain"), ("ccvs", "transresistance")])
def test_control_id_is_a_checked_voltage_source_link(layer, symbol, key):
    v = make(layer, SOURCE, "V1", dc=0)
    other = make(layer, SOURCE, "V2", dc=1)
    part = definition("builtin." + symbol + ".v1").create(
        reference="F1" if symbol == "cccs" else "H1",
        layer_id=layer.id,
        x=0,
        y=0,
        control_id=v.id,
        values_si={key: -2},
    )
    model = Circuit(layers=(layer,), components=(part, v, other))
    assert (
        model.revision
        != replace(model, components=(replace(part, control_id=other.id), v, other)).revision
    )
    assert Circuit.from_json(model.to_json()) == model
    for bad in [part.id, layer.id, v.terminals[0].id, "V1", None]:
        data = json.loads(model.to_json())
        data["components"][0]["control_id"] = bad
        with pytest.raises(ModelError):
            Circuit.from_json(json.dumps(data))
    with pytest.raises(ModelError):
        replace(model, components=(replace(v, control_id=other.id), other))


@pytest.mark.parametrize(
    ("kind", "ref", "pins", "values", "units"),
    [
        ("diode", "D1", "AK", {"is": 1e-14, "n": 1}, ["A", "1"]),
        ("npn", "Q1", "CBE", {"is": 1e-15, "bf": 100}, ["A", "1"]),
        ("pnp", "Q2", "CBE", {"is": 1e-15, "bf": 100}, ["A", "1"]),
        (
            "nmos",
            "M1",
            "DGSB",
            {"vto": 0.5, "kp": 1e-4, "w": 10e-6, "l": 1e-6},
            ["V", "A/V²", "m", "m"],
        ),
        (
            "pmos",
            "M2",
            "DGSB",
            {"vto": -0.5, "kp": 1e-4, "w": 10e-6, "l": 1e-6},
            ["V", "A/V²", "m", "m"],
        ),
    ],
)
def test_semiconductor_model_contract(layer, kind, ref, pins, values, units):
    key = f"builtin.{kind}.v1"
    part = make(layer, key, ref, **values)
    assert [p.name for p in part.terminals] == list(pins)
    assert [p.unit for p in part.parameters] == units
    model = Circuit(layers=(layer,), components=(part,))
    assert Circuit.from_json(model.to_json()) == model
    for name in values:
        with pytest.raises(ModelError):
            make(layer, key, ref, **{k: v for k, v in values.items() if k != name})
        if name != "vto":
            for invalid in (0, -1):
                with pytest.raises(ModelError, match="positive"):
                    make(layer, key, ref, **(values | {name: invalid}))
    with pytest.raises(ModelError, match="ordered terminals"):
        replace(model, components=(replace(part, terminals=part.terminals[::-1]),))
    with pytest.raises(ModelError, match="requires"):
        bad = replace(part.parameters[0], unit="ohm")
        replace(model, components=(replace(part, parameters=(bad, *part.parameters[1:])),))
