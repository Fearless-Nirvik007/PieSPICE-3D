"""Independent expectations for the circuit-only SPICE export."""

import json
from dataclasses import replace
from pathlib import Path

import pytest

from core.circuit import Circuit, Junction, Layer, ModelError, Net, Wire
from core.library import definition
from core.netlist import generate_netlist

EXPECTED = """* PieSPICE 3D
R1 N1 N2 10000
R2 N2 0 30000
V1 N1 0 DC 0.2
.end
"""


@pytest.fixture
def stack():
    path = Path(__file__).parents[1] / "examples" / "two-layer-divider.piespice.json"
    return Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))


def wire(a, b):
    return Wire(start_id=a.id, end_id=b.id)


def test_stack_and_independent_planar_equivalent(stack):
    original = stack.to_json()
    deck = generate_netlist(stack)
    assert deck.text == EXPECTED
    assert not deck.warnings
    assert deck.revision == stack.revision
    assert stack.to_json() == original
    # Place the same devices on one plane at coincident coordinates. Use direct wires.
    base = stack.layers[0]
    v, g, r, s = (
        replace(p, layer_id=base.id, x=0, y=0, rotation_deg=0) for p in stack.components
    )
    planar = Circuit(
        layers=(base,),
        components=(s, g, r, v),
        wires=(
            wire(v.terminals[0], r.terminals[0]),
            wire(r.terminals[1], s.terminals[0]),
            wire(s.terminals[1], g.terminals[0]),
            wire(g.terminals[0], v.terminals[1]),
        ),
    )
    assert generate_netlist(planar).text == deck.text


def test_deterministic_even_if_record_and_contact_order_change(stack):
    shuffled = replace(
        stack,
        components=stack.components[::-1],
        layers=stack.layers[::-1],
        wires=stack.wires[::-1],
        junctions=stack.junctions[::-1],
        vias=tuple(replace(v, junction_ids=v.junction_ids[::-1]) for v in stack.vias[::-1]),
    )
    assert generate_netlist(stack) == generate_netlist(shuffled)


def test_cut_return_splits_node_and_preserves_warnings(stack):
    circuit = replace(stack, wires=stack.wires[:-1])
    deck = generate_netlist(circuit)
    assert deck.text == EXPECTED.replace("R2 N2 0", "R2 N2 N3")
    assert [d.code for d in deck.warnings] == ["open_pin", "unused_contact"]


def test_skip_unconnected_plane_and_never_emit_user_labels(stack):
    layer = Layer(name=".include example", z=2)
    pad = stack.junctions[0]
    stray = Junction(layer_id=layer.id, x=pad.x, y=pad.y)
    alias = Net(name=".control", anchor_id=pad.id)
    deck = generate_netlist(
        replace(
            stack,
            layers=(*stack.layers, layer),
            junctions=(stray, *stack.junctions),
            nets=(alias,),
        )
    )
    assert deck.text == EXPECTED
    assert [d.code for d in deck.warnings] == ["unused_net"]


@pytest.mark.parametrize("value,token", [(-2e-7, "-2e-7"), (0, "0"), (1e-6, "0.000001")])
def test_polarity_and_multiple_grounds(stack, value, token):
    v, g, r, s = stack.components
    v = replace(v, parameters=(replace(v.parameters[0], value_si=value),), rotation_deg=90)
    g2 = definition(g.kind).create(
        reference="GND2", layer_id=s.layer_id, x=1, y=1, values_si={}
    )
    model = replace(
        stack,
        components=(g2, r, v, s, g),
        wires=(*stack.wires, wire(g2.terminals[0], s.terminals[1])),
    )
    assert generate_netlist(model).text == EXPECTED.replace("DC 0.2", "DC " + token)


@pytest.mark.parametrize("reference", ["R1 0 0 1", "V1_extra", "R;quit", "R" * 25, "RΩ"])
def test_reject_non_editor_device_names(stack, reference):
    v, g, r, s = stack.components
    model = replace(stack, components=(v, g, replace(r, reference=reference), s))
    with pytest.raises(ModelError, match="device reference"):
        generate_netlist(model)


def test_no_partial_output_on_errors(stack):
    v, g, r, s = stack.components
    with pytest.raises(ModelError, match="no_devices"):
        generate_netlist(Circuit(layers=stack.layers))
    with pytest.raises(ModelError, match="missing_ground"):
        generate_netlist(Circuit(layers=stack.layers, components=(r,)))
    with pytest.raises(ModelError, match="floating_island"):
        generate_netlist(replace(stack, vias=()))
    with pytest.raises(ModelError, match="shorted_source"):
        generate_netlist(replace(stack, wires=(*stack.wires, wire(*v.terminals))))
    with pytest.raises(ModelError, match="Unknown component kind"):
        generate_netlist(replace(stack, components=(v, g, replace(r, kind="custom"), s)))


def test_explicit_midpoint_junction_and_ground_tap(stack):
    _, _, r, s = stack.components
    tap = Junction(layer_id=r.layer_id, x=4, y=0)
    g = definition("builtin.ground.v1").create(
        reference="GND2", layer_id=r.layer_id, x=0, y=0, values_si={}
    )
    split = replace(
        stack,
        components=(*stack.components, g),
        junctions=(*stack.junctions, tap),
        wires=(
            *stack.wires[:2],
            *stack.wires[3:],
            wire(r.terminals[1], tap),
            wire(tap, s.terminals[0]),
        ),
    )
    assert generate_netlist(split).text == EXPECTED
    shunt = replace(split, wires=(*split.wires, wire(tap, g.terminals[0])))
    result = generate_netlist(shunt)
    assert result.text == EXPECTED.replace("N2", "0")
    assert [issue.code for issue in result.warnings] == ["bypassed_resistor"]


def test_semiconductor_netlist_and_insulated_gate():
    path = Path(__file__).parents[1] / "examples" / "semiconductor-bias.piespice.json"
    circuit = Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))
    expected = """* PieSPICE 3D
D1 N1 0 PS_D1
M1 N2 N2 0 0 PS_M1 W=0.00001 L=0.000001
M2 N3 N3 0 0 PS_M2 W=0.00001 L=0.000001
Q1 N2 N1 0 PS_Q1
Q2 N3 N4 0 PS_Q2
V1 N2 0 DC 1
V2 N3 0 DC -1
V3 N1 0 DC 0.6
V4 N4 0 DC -0.6
.model PS_D1 D (IS=1e-14 N=1)
.model PS_M1 NMOS (LEVEL=1 VTO=0.5 KP=0.0001)
.model PS_M2 PMOS (LEVEL=1 VTO=-0.5 KP=0.0001)
.model PS_Q1 NPN (IS=1e-15 BF=100)
.model PS_Q2 PNP (IS=1e-15 BF=100)
.end
"""
    assert generate_netlist(circuit).text == expected
    shuffled = replace(
        circuit,
        components=tuple(
            replace(part, parameters=part.parameters[::-1])
            for part in reversed(circuit.components)
        ),
    )
    assert shuffled.revision == circuit.revision
    assert generate_netlist(shuffled).text == expected
    mos = next(p for p in circuit.components if p.reference == "M1")
    gate = mos.terminals[1].id
    cut = replace(
        circuit, wires=tuple(w for w in circuit.wires if gate not in (w.start_id, w.end_id))
    )
    with pytest.raises(ModelError, match="floating_island"):
        generate_netlist(cut)
    for bad in ("D3", "M x", "M1;run"):
        changed = replace(
            circuit,
            components=tuple(
                replace(p, reference=bad) if p == mos else p for p in circuit.components
            ),
        )
        with pytest.raises(ModelError, match="valid M"):
            generate_netlist(changed)
