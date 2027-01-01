"""DC integration with ngspice, including independent hand calculations."""

import json
from dataclasses import replace
from pathlib import Path

import pytest

from core import ngspice
from core.circuit import Circuit, Layer, ModelError, Wire
from core.library import definition
from core.operating_point import run_operating_point


@pytest.fixture
def divider():
    path = Path(__file__).parents[1] / "examples" / "two-layer-divider.piespice.json"
    return Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))


@pytest.mark.parametrize(
    ("voltage", "midpoint", "source_current"),
    [(0.2, 0.15, -5e-6), (-0.4, -0.3, 10e-6), (0, 0, 0)],
)
def test_dc_stack_and_evidence(tmp_path, divider, voltage, midpoint, source_current):
    v, *parts = divider.components
    v = replace(v, parameters=(replace(v.parameters[0], value_si=voltage),))
    model = replace(divider, components=(v, *parts))
    result = run_operating_point(model, tmp_path)
    assert result["passed"] and result["version"], result
    assert result["analysis"] == ".op" and result["revision"] == model.revision
    assert not result["warnings"]
    assert result["readings"] == pytest.approx(
        {"v(n1)": voltage, "v(n2)": midpoint, "i(v1)": source_current},
        rel=1e-10,
        abs=1e-15,
    )
    job = tmp_path / result["job"]
    assert json.loads((job / "report.json").read_bytes()) == result
    assert Circuit.from_json((job / "circuit.json").read_text(encoding="utf8")) == model
    dc = job / "dc"
    assert json.loads((dc / "process.json").read_bytes())["exit_code"] == 0
    assert (dc / "op.raw").is_file()
    assert (dc / "input.cir").read_bytes().endswith(b".options filetype=ascii\n.op\n.end\n")


def test_multiple_sources_and_reversed_polarity(tmp_path):
    base = Layer(name="Base", z=0)

    def part(kind, ref, **values):
        return definition(f"builtin.{kind}.v1").create(
            reference=ref, x=0, y=0, layer_id=base.id, values_si=values
        )

    a = part("dc_voltage", "V_A", dc=2)
    b = part("dc_voltage", "vBias", dc=1)
    r = part("resistor", "R1", resistance=3000)
    g = part("ground", "GND1")
    model = Circuit(
        layers=(base,),
        components=(a, b, r, g),
        wires=tuple(
            Wire(start_id=p.id, end_id=q.id)
            for p, q in (
                (a.terminals[0], r.terminals[0]),
                (b.terminals[1], r.terminals[1]),
                (a.terminals[1], g.terminals[0]),
                (b.terminals[0], g.terminals[0]),
            )
        ),
    )
    report = run_operating_point(model, tmp_path)
    # +2 V to -1 V through 3 kΩ. Current exits the positive pin of both sources.
    assert report["passed"], report
    assert report["readings"] == pytest.approx(
        {"v(n1)": 2, "v(n2)": -1, "i(v_a)": -0.001, "i(vbias)": -0.001},
        rel=1e-10,
        abs=1e-15,
    )


def test_single_node_and_advisory(tmp_path, divider):
    _, g, r, _ = divider.components
    r = replace(r, layer_id=g.layer_id)
    wire = Wire(start_id=r.terminals[1].id, end_id=g.terminals[0].id)
    model = Circuit(layers=divider.layers, components=(r, g), wires=(wire,))
    result = run_operating_point(model, tmp_path)
    assert result["readings"] == {"v(n1)": 0}
    assert result["warnings"] == ["open_pin"]
    grounded = replace(
        model, wires=(wire, Wire(start_id=r.terminals[0].id, end_id=g.terminals[0].id))
    )
    with pytest.raises(ModelError, match="grounded"):
        run_operating_point(grounded, tmp_path)


def test_bad_input_never_starts_a_job(tmp_path, divider):
    with pytest.raises(ModelError, match="floating_island"):
        run_operating_point(replace(divider, vias=()), tmp_path)
    v, *others = divider.components
    with pytest.raises(ModelError, match="device reference"):
        run_operating_point(
            replace(divider, components=(replace(v, reference="V1 .op"), *others)), tmp_path
        )
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize(
    "broken",
    [
        None,
        "No. Points: 2",
        "Flags: complex",
        "v(n1) current",
        "v(n1) voltage",
        "v(n3) voltage",
        "truncated",
        "nan",
        "1e-999",
        "1e999",
    ],
)
def test_missing_invalid_or_incomplete_readings_fail_closed(
    tmp_path, divider, monkeypatch, broken
):
    def simulate(_solver, _deck, folder, *, save_op):
        assert save_op
        folder.mkdir()
        if broken is None:
            return
        raw = """Plotname: Operating Point
Flags: real
No. Variables: 3
No. Points: 1
Variables:
0 v(n1) voltage
1 v(n2) voltage
2 i(v1) current
Values:
0 0.2
0.15
-5e-6
"""
        if broken.startswith("No."):
            raw = raw.replace("No. Points: 1", broken)
        elif broken.startswith("Flags"):
            raw = raw.replace("Flags: real", broken)
        elif broken.startswith("v("):
            raw = raw.replace("v(n2) voltage", broken)
        else:
            raw = raw.replace("-5e-6", "" if broken == "truncated" else broken)
        (folder / "op.raw").write_bytes(raw.encode())

    monkeypatch.setattr(ngspice, "run_batch", simulate)
    report = run_operating_point(divider, tmp_path)
    assert not report["passed"] and "readings" not in report
    assert report["message"]
    assert json.loads((tmp_path / report["job"] / "report.json").read_bytes()) == report
