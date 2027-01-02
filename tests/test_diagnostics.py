"""Expected topology findings, without running a solver."""

from dataclasses import replace

import pytest

from core.circuit import Circuit, Junction, Layer, ModelError, Via, Wire
from core.diagnostics import Diagnostic, check_circuit
from core.library import definition

BASE = Layer(name="Base", z=0)
TOP = Layer(name="Top", z=5)


def device(name, value=1, layer=BASE):
    kind, parameters = {
        "C": ("capacitor", {"capacitance": value}),
        "L": ("inductor", {"inductance": value}),
        "R": ("resistor", {"resistance": value}),
        "V": ("dc_voltage", {"dc": value}),
        "G": ("ground", {}),
    }[name[0]]
    return definition(f"builtin.{kind}.v1").create(
        reference=name, layer_id=layer.id, x=0, y=0, values_si=parameters
    )


def wire(a, b):
    return Wire(start_id=a.id, end_id=b.id)


def codes(circuit):
    return [d.code for d in check_circuit(circuit)]


def test_empty_and_unknown_devices_cannot_pass():
    blank = Circuit(layers=(BASE,))
    assert codes(blank) == ["no_devices"]
    assert codes(replace(blank, components=(device("GND1"),))) == ["no_devices"]
    with pytest.raises(ModelError, match="Unknown component kind"):
        check_circuit(replace(blank, components=(replace(device("R1"), kind="custom"),)))


def test_disconnected_ground_and_multiple_islands_even_at_identical_coordinates():
    r, s, g = device("R1"), device("V1"), device("GND1")
    model = Circuit(layers=(BASE,), components=(r, s))
    assert codes(model) == ["missing_ground"] + ["open_pin"] * 4
    model = replace(model, components=(g, r, s))
    issues = check_circuit(model)
    assert codes(model) == ["floating_island"] * 2 + ["open_pin"] * 4
    assert {d.endpoint_ids for d in issues[:2]} == {
        tuple(sorted(t.id for t in p.terminals)) for p in (r, s)
    }
    chain = replace(model, wires=(wire(r.terminals[1], s.terminals[0]),))
    assert codes(chain) == ["floating_island", "open_pin", "open_pin"]
    grounded = replace(chain, wires=(*chain.wires, wire(s.terminals[1], g.terminals[0])))
    assert check_circuit(grounded) == (Diagnostic("warning", "open_pin", (r.terminals[0].id,)),)


@pytest.mark.parametrize(
    ("name", "value", "severity", "code"),
    [
        ("C1", 1e-6, "warning", "bypassed_capacitor"),
        ("L1", 1e-3, "error", "shorted_inductor"),
        ("R1", 1000, "warning", "bypassed_resistor"),
        ("V1", -0.2, "error", "shorted_source"),
        ("V1", 1e-15, "error", "shorted_source"),
        ("V1", 0, "error", "redundant_source"),
    ],
)
def test_global_ground_bypass(name, value, severity, code):
    part, g, h = device(name, value), device("GND1"), device("GND2")
    a, b = part.terminals
    model = Circuit(
        layers=(BASE,),
        components=(part, g, h),
        wires=(wire(a, g.terminals[0]), wire(b, h.terminals[0])),
    )
    assert check_circuit(model) == (Diagnostic(severity, code, tuple(sorted((a.id, b.id)))),)


@pytest.mark.parametrize("value", [1, 2, -1, 0])
def test_parallel_sources_equal_or_conflicting_and_resistor_control(value):
    v, w, g = device("V1"), device("V2", value), device("GND1")
    a, b = v.terminals
    c, d = w.terminals
    model = Circuit(
        layers=(BASE,),
        components=(v, w, g),
        wires=(wire(a, c), wire(b, d), wire(b, g.terminals[0])),
    )
    before = model.to_json()
    assert codes(model) == ["source_loop"]
    assert check_circuit(model) == check_circuit(replace(model, components=(w, g, v)))
    assert model.to_json() == before
    r = device("R1")
    control = replace(
        model,
        components=(v, r, g),
        wires=(wire(a, r.terminals[0]), wire(b, r.terminals[1]), model.wires[2]),
    )
    assert check_circuit(control) == ()


def test_source_triangle_with_zero_sum_still_has_nonunique_branch_current():
    v, w, x, g = device("V1"), device("V2"), device("V3", -2), device("GND1")
    a, b = v.terminals
    c, d = w.terminals
    e, f = x.terminals
    circuit = Circuit(
        layers=(BASE,),
        components=(g, v, w, x),
        wires=(wire(a, g.terminals[0]), wire(b, c), wire(d, e), wire(f, a)),
    )
    assert codes(circuit) == ["source_loop"]


def test_two_layer_return_path_and_unused_conductors():
    g, h = device("GND1"), device("GND2", layer=TOP)
    r, s = device("R1"), device("R2", layer=TOP)
    a, b = r.terminals
    c, d = s.terminals
    x, y = (Junction(layer_id=p.id, x=1, y=0) for p in (BASE, TOP))
    model = Circuit(
        layers=(BASE, TOP),
        components=(g, h, r, s),
        junctions=(x, y),
        vias=(Via(junction_ids=(y.id, x.id)),),
        wires=(wire(g.terminals[0], a), wire(h.terminals[0], d), wire(b, x), wire(y, c)),
    )
    assert check_circuit(model) == ()
    cut = replace(model, wires=model.wires[:-1])
    assert codes(cut) == ["open_pin", "open_pin", "unused_contact"]
    assert check_circuit(cut)[-1].endpoint_ids == (y.id,)
    assert codes(replace(cut, vias=())) == [
        "dangling_junction",
        "open_pin",
        "open_pin",
        "unused_net",
    ]
    assert codes(replace(cut, wires=cut.wires[:-1])) == ["open_pin", "open_pin", "unused_net"]


def test_capacitor_is_not_a_dc_reference_even_with_every_pin_wired():
    c, r, g = device("C1"), device("R1"), device("GND1")
    a, b = c.terminals
    x, y = r.terminals
    model = Circuit(
        layers=(BASE,),
        components=(c, r, g),
        wires=(wire(a, g.terminals[0]), wire(b, x), wire(b, y)),
    )
    assert codes(model) == ["floating_island", "bypassed_resistor"]
    assert check_circuit(model)[0].endpoint_ids == tuple(sorted([b.id, x.id, y.id]))


@pytest.mark.parametrize("parallel", ["V1", "L2", "R1", "C1"])
def test_inductor_closes_ideal_dc_loops(parallel):
    coil, part, g = device("L1"), device(parallel), device("GND1")
    a, b = coil.terminals
    c, d = part.terminals
    model = Circuit(
        layers=(BASE,),
        components=(coil, part, g),
        wires=(wire(a, c), wire(b, d), wire(b, g.terminals[0])),
    )
    assert codes(model) == (["source_loop"] if parallel in {"V1", "L2"} else [])


@pytest.mark.parametrize(
    "kind,parameter", [("dc_current", "dc"), ("vccs", "transconductance"), ("cccs", "gain")]
)
def test_current_output_does_not_ground_a_floating_load(kind, parameter):
    g = device("GND1")
    part = definition(f"builtin.{kind}.v1").create(
        reference=definition(f"builtin.{kind}.v1").prefix + "1",
        layer_id=BASE.id,
        x=0,
        y=0,
        values_si={parameter: 1},
    )
    model = Circuit(
        layers=(BASE,),
        components=(part, g),
        wires=tuple(wire(t, g.terminals[0]) for t in part.terminals[1:]),
    )
    assert "floating_island" in codes(model)
    if kind == "cccs":
        assert "missing_control" in codes(model)
    short = replace(model, wires=(*model.wires, wire(part.terminals[0], g.terminals[0])))
    assert "bypassed_current" in codes(short)


def test_voltage_sense_pins_are_not_a_dc_path():
    g = device("GND1")
    e = definition("builtin.vcvs.v1").create(
        reference="E1", layer_id=BASE.id, x=0, y=0, values_si={"gain": 2}
    )
    model = Circuit(
        layers=(BASE,),
        components=(e, g),
        wires=(wire(e.terminals[1], g.terminals[0]), wire(e.terminals[3], g.terminals[0])),
    )
    assert Diagnostic("error", "floating_island", (e.terminals[2].id,)) in check_circuit(model)
    model = replace(model, wires=(*model.wires, wire(e.terminals[0], g.terminals[0])))
    assert "shorted_controlled_voltage" in codes(model)
