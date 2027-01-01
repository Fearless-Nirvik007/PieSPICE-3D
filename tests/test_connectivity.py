"""Independent expectations for the ideal connection graph."""

from dataclasses import replace

from core.circuit import Circuit, Component, Junction, Layer, Net, Terminal, Via, Wire
from core.connectivity import extract_nodes
from core.library import definition


def test_no_endpoints():
    assert extract_nodes(Circuit(layers=(Layer(name="Base", z=0),))) == ()


def test_ground_is_global_but_terminal_names_and_zero_voltage_do_not_join_nodes():
    planes = (Layer(name="Bottom", z=0), Layer(name="Top", z=5))
    grounds = tuple(
        definition("builtin.ground.v1").create(
            reference=f"GND{i}", layer_id=p.id, x=0, y=0, values_si={}
        )
        for i, p in enumerate(planes)
    )
    source = definition("builtin.dc_voltage.v1").create(
        reference="V1", layer_id=planes[0].id, x=1, y=0, values_si={"dc": 0}
    )
    custom = Component(
        reference="X1",
        layer_id=planes[0].id,
        x=0,
        y=0,
        kind="custom",
        terminals=(Terminal(name="0"),),
    )
    model = Circuit(layers=planes, components=(*grounds, source, custom))
    nodes = extract_nodes(model)
    assert len(nodes) == 4
    (reference,) = (node for node in nodes if node.is_ground)
    assert set(reference.endpoint_ids) == {g.terminals[0].id for g in grounds}
    assert all(len(n.endpoint_ids) == 1 for n in nodes if not n.is_ground)
    assert all(not n.branch_ids for n in nodes)


def test_cycles_names_isolation_and_split_after_removal():
    layer = Layer(name="L1", z=0)
    points = tuple(Junction(layer_id=layer.id, x=i, y=0) for i in range(4))
    a, b, c, d = (p.id for p in points)
    wires = tuple(Wire(start_id=x, end_id=y) for x, y in [(a, b), (c, a), (c, b), (b, d)])
    aliases = (Net(name="sense", anchor_id=a), Net(name="return", anchor_id=d))
    circuit = Circuit(layers=(layer,), junctions=points, wires=wires, nets=aliases)
    before = circuit.to_json()
    (node,) = extract_nodes(circuit)
    assert node.names == ("return", "sense")
    assert node.branch_ids == (b,)
    assert set(node.endpoint_ids) == {a, b, c, d}
    assert set(node.wire_ids) == {w.id for w in wires}
    assert circuit.to_json() == before
    split = extract_nodes(replace(circuit, wires=wires[:-1]))
    assert {n.names: set(n.endpoint_ids) for n in split} == {
        ("sense",): {a, b, c},
        ("return",): {d},
    }
    assert all(not n.branch_ids for n in split)


def test_only_listed_pads_participate_and_via_order_does_not_change_branches():
    layers = tuple(Layer(name=f"L{i}", z=i * 5) for i in range(4))
    pads = tuple(Junction(layer_id=p.id, x=0, y=0) for p in layers)
    tap = Junction(layer_id=layers[2].id, x=1, y=0)
    a, skip, c, d = (p.id for p in pads)
    via = Via(junction_ids=(c, d, a))
    circuit = Circuit(
        layers=layers,
        junctions=(*pads, tap),
        vias=(via,),
        wires=(Wire(start_id=c, end_id=tap.id),),
    )
    nodes = extract_nodes(circuit)
    assert len(nodes) == 2
    (joined,) = (n for n in nodes if n.via_ids)
    assert set(joined.endpoint_ids) == {a, c, d, tap.id}
    assert joined.branch_ids == (c,)
    assert any(n.endpoint_ids == (skip,) for n in nodes)
    reordered = replace(circuit, vias=(replace(via, junction_ids=(a, c, d)),))
    assert extract_nodes(reordered) == nodes
