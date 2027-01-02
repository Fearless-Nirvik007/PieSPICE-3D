"""Small-signal transfer checks with independent complex analytical references."""

import cmath
import json
import math
from dataclasses import asdict, replace
from pathlib import Path

import pytest

from core.ac import AC
from core.circuit import Circuit, ModelError
from core.dc_results import parse_ac
from core.netlist import generate_netlist
from core.ngspice import SolverError
from core.operating_point import run_ac, run_operating_point


def example(name):
    path = Path(__file__).parents[1] / "examples" / (name + ".piespice.json")
    return Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))


@pytest.fixture
def rc():
    return example("two-layer-rc-pulse")


@pytest.fixture
def spec(rc):
    return AC(rc.components[0].id, 1, 0, "dec", 10, 1, 10000)


def phasor(point, part, field="voltage_v"):
    return complex(
        *(point[axis]["mapping"]["devices"][part.id][field] for axis in ("real", "imag"))
    )


@pytest.mark.parametrize("storage", ["C", "L"])
@pytest.mark.parametrize("phase", [0, 37, -90])
def test_ac_two_layer_transfer(tmp_path, rc, spec, storage, phase):
    v, g, r, x = rc.components
    if storage == "L":
        param = replace(x.parameters[0], name="inductance", unit="H", value_si=10)
        x = replace(x, reference="L1", kind="builtin.inductor.v1", parameters=(param,))
        rc = replace(rc, components=(v, g, r, x))
    spec = replace(spec, phase_deg=phase, magnitude=0.2)
    before = generate_netlist(rc)
    result = run_ac(rc, spec, tmp_path)
    assert result["passed"], result.get("message")
    assert result["analysis"] == ".ac" and result["ac"] == asdict(spec)
    assert result["unit"] == "Hz" and len(result["points"]) == 41
    job = tmp_path / result["job"]
    assert json.loads((job / "report.json").read_bytes()) == result
    assert (job / "circuit.json").read_text(encoding="utf8") == rc.to_json()
    deck = (job / "ac" / "input.cir").read_text()
    assert deck.endswith(".ac dec 10 1 10000\n.end\n") and deck.count("\n.end\n") == 1
    assert f"DC 0 AC 0.2 {phase}" in deck
    assert generate_netlist(rc) == before and " AC " not in before.text
    drive = cmath.rect(0.2, math.radians(phase))
    for i, p in enumerate(result["points"]):
        f = 10 ** (i / 10)
        assert p["frequency_hz"] == pytest.approx(f, rel=1e-11)
        jw = 2j * math.pi * f
        z = 1 / (jw * 1e-7) if storage == "C" else jw * 10
        current = drive / (10_000 + z)
        assert phasor(p, x) == pytest.approx(z * current, abs=1e-12)
        assert phasor(p, r) == pytest.approx(10_000 * current, abs=1e-12)
        assert phasor(p, v, "current_a") == pytest.approx(-current, abs=1e-15)
        assert phasor(p, x, "current_a") == pytest.approx(current, abs=1e-15)
        assert phasor(p, r, "current_a") == pytest.approx(current, abs=1e-15)
    op = run_operating_point(rc, tmp_path)
    assert op["passed"] and all(value == 0 for value in op["readings"].values())


def test_ac_cutoff(tmp_path, rc, spec):
    fc = 1 / (2 * math.pi * 1e-3)
    report = run_ac(rc, replace(spec, scale="lin", points=1, start_hz=fc, stop_hz=fc), tmp_path)
    assert report["passed"], report.get("message")
    value = phasor(report["points"][0], rc.components[-1])
    assert value == pytest.approx(0.5 - 0.5j, abs=1e-12)
    assert 20 * math.log10(abs(value)) == pytest.approx(-3.01029995664, abs=1e-10)
    assert math.degrees(cmath.phase(value)) == pytest.approx(-45, abs=1e-10)


@pytest.mark.parametrize(
    "scale,n,stop,frequencies",
    [
        ("lin", 2, 10, [1, 10]),
        ("lin", 4, 10, [1, 4, 7, 10]),
        ("oct", 2, 8, [2 ** (i / 2) for i in range(7)]),
        ("oct", 1, 20, [1, 2, 4, 8, 16]),
        ("dec", 1, 100, [1, 10, 100]),
        ("dec", 1, 2, [1]),
    ],
)
def test_ac_grids_on_single_layer(tmp_path, scale, n, stop, frequencies):
    model = example("one-layer-divider")
    by_ref = {p.reference: p for p in model.components}
    result = run_ac(model, AC(by_ref["V1"].id, 1, 0, scale, n, 1, stop), tmp_path)
    assert result["passed"], result.get("message")
    assert [p["frequency_hz"] for p in result["points"]] == pytest.approx(
        frequencies, rel=1e-11
    )
    for p in result["points"]:
        assert phasor(p, by_ref["R2"]) == pytest.approx(0.75 + 0j, abs=1e-12)


def test_ac_partial_decade(tmp_path, rc, spec):
    spec = replace(spec, points=3, stop_hz=5)
    plan = spec.checked(rc)
    fixed = [1, 10 ** (1 / 3), 10 ** (2 / 3)]
    fitted = [1, math.sqrt(5), 5]
    plan.check_frequencies(fixed)
    plan.check_frequencies(fitted)
    with pytest.raises(SolverError):
        plan.check_frequencies([1, 2, 5])
    result = run_ac(rc, spec, tmp_path)
    assert result["passed"], result.get("message")
    grid = [p["frequency_hz"] for p in result["points"]]
    assert any(grid == pytest.approx(g, rel=1e-11) for g in (fixed, fitted))


def test_ac_current_and_dependent_sources(tmp_path):
    model = example("controlled-sources")
    parts = {p.reference: p for p in model.components}
    spec = AC(parts["I1"].id, 2e-3, -30, "oct", 2, 100, 400)
    result = run_ac(model, spec, tmp_path)
    assert result["passed"], result.get("message")
    current = cmath.rect(2e-3, -math.pi / 6)
    for p in result["points"]:
        for ref, expected in (("I1", current), ("F1", 3 * current), ("G1", 2 * current)):
            assert phasor(p, parts[ref], "current_a") == pytest.approx(expected, abs=1e-15)
        assert phasor(p, parts["H1"]) == pytest.approx(4000 * current, abs=1e-12)
        assert phasor(p, parts["E1"]) == pytest.approx(2000 * current, abs=1e-12)
        assert phasor(p, parts["V1"]) == 0j


def test_ac_diode_linearized_at_drawn_bias(tmp_path):
    model = example("semiconductor-bias")
    parts = {p.reference: p for p in model.components}
    result = run_ac(model, AC(parts["V3"].id, 0.001, 0, "lin", 3, 1, 3), tmp_path)
    assert result["passed"], result.get("message")
    deck = (tmp_path / result["job"] / "ac" / "input.cir").read_text()
    assert "DC 0.6 AC 0.001 0" in deck
    thermal = 1.380649e-23 * 300.15 / 1.602176634e-19
    expected = 1e-3 * 1e-14 * math.exp(0.6 / thermal) / thermal
    for p in result["points"]:
        assert phasor(p, parts["D1"], "current_a") == pytest.approx(expected, rel=1e-4)
        assert phasor(p, parts["Q1"], "current_a") == pytest.approx(expected / 10, rel=1e-4)
        assert abs(phasor(p, parts["M2"], "current_a")) < 1e-15


@pytest.mark.parametrize(
    "bad",
    [
        {"source_id": "V1\n.end"},
        {"source_id": None},
        {"magnitude": 0},
        {"magnitude": math.nan},
        {"phase_deg": 361},
        {"phase_deg": True},
        {"start_hz": 0},
        {"stop_hz": 0.1},
        {"stop_hz": 1},
        {"points": 0},
        {"points": True},
        {"points": 1.5},
        {"points": 4096},
        {"scale": "lin 1 1 1\n.end"},
        {"scale": "lin", "points": 1},
        {"scale": "lin", "points": 4000},
    ],
)
def test_ac_invalid_before_job(tmp_path, rc, spec, bad):
    with pytest.raises(ModelError):
        run_ac(rc, replace(spec, **bad), tmp_path)
    assert not list(tmp_path.iterdir())


def test_ac_raw_integrity(tmp_path, rc, spec):
    result = run_ac(rc, spec, tmp_path)
    path = tmp_path / result["job"] / "ac" / "ac.raw"
    raw = path.read_text()
    netlist = generate_netlist(rc)
    with pytest.raises(SolverError, match="revision"):
        parse_ac(path, rc, netlist, replace(spec, phase_deg=10).checked(rc))
    header, body = raw.split("Values:\n")
    fields = body.split()

    def corrupt(index, token):
        values = fields.copy()
        values[index] = token
        return header + "Values:\n" + " ".join(values)

    # Only the first field of the frequency axis represents physical data.
    path.write_text(corrupt(1, "1,6.91e-310"))
    assert parse_ac(path, rc, netlist, spec.checked(rc)) == result["points"]

    for bad in (
        raw.replace("Flags: complex", "Flags: real"),
        raw.replace("AC Analysis", "Operating Point"),
        raw.replace("i(v.c1)", "i(v.c2)"),
        raw + " 0",
        corrupt(1, "0,1"),
        corrupt(1, "1,NaN"),
        corrupt(7, "1,0"),
        corrupt(7, "1.25,0"),
        corrupt(-1, "NaN,0"),
        corrupt(-1, "1e-999,0"),
        corrupt(-1, "1"),
        corrupt(3, "0,1"),
        corrupt(-1, ""),
    ):
        path.write_text(bad)
        with pytest.raises(SolverError):
            parse_ac(path, rc, netlist, spec.checked(rc))


def test_ac_failed_job_no_partial_results(tmp_path, rc, spec, monkeypatch):
    monkeypatch.setenv("NGSPICE", str(tmp_path / "missing"))
    result = run_ac(rc, spec, tmp_path)
    assert not result["passed"] and "points" not in result
    assert result["failure"]["code"] == "missing_solver"
