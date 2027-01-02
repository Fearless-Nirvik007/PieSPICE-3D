"""Time-domain checks against finite-slope analytical RC and RL responses."""

import json
import math
from dataclasses import asdict, replace
from pathlib import Path

import pytest

from core.circuit import Circuit, ModelError
from core.dc_results import parse_transient
from core.netlist import generate_netlist
from core.ngspice import SolverError
from core.operating_point import run_operating_point, run_transient
from core.transient import Pulse, Transient


def example(name):
    path = Path(__file__).parents[1] / "examples" / (name + ".piespice.json")
    return Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))


@pytest.fixture
def rc():
    return example("two-layer-rc-pulse")


@pytest.fixture
def spec(rc):
    return Transient(
        20e-6, 8e-3, pulse=Pulse(rc.components[0].id, 0, 1, 1e-3, 100e-6, 100e-6, 3e-3, 10e-3)
    )


def response(time, tau):
    # Unit ramp of finite duration. Subtract a second delayed ramp for discharge.
    def ramp(t):
        return t + tau * math.expm1(-t / tau) if t > 0 else 0

    def edge(t):
        return (ramp(t) - ramp(t - 1e-4)) / 1e-4

    return edge(time - 1e-3) - edge(time - 4.1e-3)


@pytest.mark.parametrize("storage", ["C", "L"])
def test_transient_two_layer_pulse(tmp_path, rc, spec, storage):
    source, ground, resistor, passive = rc.components
    if storage == "L":
        param = replace(passive.parameters[0], name="inductance", unit="H", value_si=10)
        passive = replace(
            passive, kind="builtin.inductor.v1", reference="L1", parameters=(param,)
        )
        rc = replace(rc, components=(source, ground, resistor, passive))
    report = run_transient(rc, spec, tmp_path)
    assert report["passed"], report.get("message")
    assert report["analysis"] == ".tran" and report["transient"] == asdict(spec)
    assert report["revision"] == rc.revision and not report["warnings"]
    job = tmp_path / report["job"]
    assert json.loads((job / "report.json").read_bytes()) == report
    assert (job / "circuit.json").read_text(encoding="utf8") == rc.to_json()
    deck = (job / "tran" / "input.cir").read_text()
    assert deck.endswith(".tran 0.00002 0.008\n.end\n")
    assert "DC 0 PULSE(0 1 0.001 0.0001 0.0001 0.003 0.01)" in deck
    assert "PULSE" not in generate_netlist(rc).text
    points = report["points"]
    assert points[0]["time_s"] == 0 and points[-1]["time_s"] == pytest.approx(0.008)
    assert len(points) > 400
    worst = 0
    for point in points:
        t = point["time_s"]
        devices = point["mapping"]["devices"]
        v, r, x = (devices[p.id] for p in (source, resistor, passive))
        expected = max(0, min(1, (t - 0.001) / 1e-4, (0.0042 - t) / 1e-4))
        assert v["voltage_v"] == pytest.approx(expected, abs=1e-12)
        assert abs(v["voltage_v"] - r["voltage_v"] - x["voltage_v"]) < 1e-12
        assert abs(r["current_a"] - x["current_a"]) < 1e-12
        assert abs(v["current_a"] + x["current_a"]) < 1e-12
        assert x["current_vector"] == ("i(@c1[i])" if storage == "C" else "i(l1)")
        actual = x["voltage_v"] if storage == "C" else x["current_a"] * 10000
        worst = max(worst, abs(actual - response(t, 0.001)))
    print(storage, "maximum normalized error", worst)
    assert worst < 1e-4
    op = run_operating_point(rc, tmp_path)
    assert op["mapping"]["devices"][passive.id]["current_a"] == 0


def test_transient_current_controls_and_delayed_storage(tmp_path):
    model = example("controlled-sources")
    ids = {p.reference: p.id for p in model.components}
    pulse = Pulse(ids["I1"], -1e-3, 1e-3, 0, 1e-4, 1e-4, 2e-4, 1e-3)
    spec = Transient(1e-5, 0.002, 0.0002, 2e-5, pulse)
    report = run_transient(model, spec, tmp_path)
    assert report["passed"], report.get("message")
    assert report["points"][0]["time_s"] >= spec.start - 1e-15
    for point in report["points"]:
        t = point["time_s"] % 1e-3
        current = -1e-3 + 2e-3 * max(0, min(1, t / 1e-4, (4e-4 - t) / 1e-4))
        devices = point["mapping"]["devices"]
        assert devices[ids["I1"]]["current_a"] == pytest.approx(current, abs=1e-13)
        assert devices[ids["F1"]]["current_a"] == pytest.approx(3 * current, abs=1e-12)
        assert devices[ids["H1"]]["voltage_v"] == pytest.approx(4000 * current, abs=1e-10)


def test_transient_steady_semiconductors(tmp_path):
    model = example("semiconductor-bias")
    op = run_operating_point(model, tmp_path)
    result = run_transient(model, Transient(1e-6, 1e-4), tmp_path)
    assert result["passed"], result.get("message")
    for p in result["points"]:
        assert p["readings"] == pytest.approx(op["readings"], rel=1e-6, abs=3e-12)


@pytest.mark.parametrize(
    "bad",
    [
        {"step": 0},
        {"step": -1},
        {"step": True},
        {"step": 1e-13},
        {"step": 1},
        {"start": 0.008},
        {"start": -1},
        {"stop": math.inf},
        {"stop": "1m"},
        {"maximum": 0},
        {"maximum": 1e-10},
        {"maximum": math.nan},
    ],
)
def test_transient_invalid_timing(tmp_path, rc, spec, bad):
    with pytest.raises(ModelError):
        run_transient(rc, replace(spec, **bad), tmp_path)
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize(
    "bad",
    [
        {"source_id": "V1"},
        {"source_id": "V1\n.end"},
        {"initial": math.nan},
        {"level": "1"},
        {"delay": 0.008},
        {"delay": -1},
        {"rise": 0},
        {"fall": 1e-18},
        {"width": 0.1},
        {"period": 0},
        {"period": 1e-6, "rise": 1e-7, "fall": 1e-7, "width": 1e-7},
    ],
)
def test_transient_invalid_pulse(tmp_path, rc, spec, bad):
    with pytest.raises(ModelError):
        run_transient(rc, replace(spec, pulse=replace(spec.pulse, **bad)), tmp_path)
    assert not list(tmp_path.iterdir())


def test_transient_require_complete_bound_time_series(tmp_path, rc, spec):
    result = run_transient(rc, spec, tmp_path)
    path = tmp_path / result["job"] / "tran" / "tran.raw"
    netlist = generate_netlist(rc)
    raw = path.read_text()
    for other in (replace(spec, step=1e-5), replace(spec, pulse=replace(spec.pulse, level=2))):
        with pytest.raises(SolverError, match="revision"):
            parse_transient(path, rc, netlist, other.checked(rc))
    header, body = raw.split("Values:\n")
    fields = body.split()

    def corrupt(index, token):
        values = fields.copy()
        values[index] = token
        return header + "Values:\n" + " ".join(values)

    for bad in (
        raw.replace("Transient Analysis", "Operating Point"),
        raw.replace("time\ttime", "time\tvoltage"),
        raw.replace("@c1[i]", "@c1[v]"),
        raw + " 0",
        raw[: raw.rfind(fields[-1])],
        corrupt(3, "0.001"),  # Initial V1 bias conflicts with the requested pulse.
        corrupt(1, "1e-9"),
        corrupt(7, "0"),
        corrupt(7, "0.001"),
        corrupt(-5, "0.007999"),
        corrupt(-1, "NaN"),
        corrupt(-1, "1e-999"),
    ):
        path.write_text(bad)
        with pytest.raises(SolverError):
            parse_transient(path, rc, netlist, spec.checked(rc))


def test_transient_failed_job_no_samples(tmp_path, rc, spec, monkeypatch):
    monkeypatch.setenv("NGSPICE", str(tmp_path / "absent"))
    result = run_transient(rc, spec, tmp_path)
    assert not result["passed"] and "points" not in result
    assert result["failure"]["code"] == "missing_solver"
