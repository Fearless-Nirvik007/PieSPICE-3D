"""DC integration with ngspice, including independent hand calculations."""

import json
import math
import subprocess
from dataclasses import replace
from pathlib import Path
from uuid import uuid4

import pytest

from core import ngspice
from core.circuit import Circuit, Junction, Layer, ModelError, Net, Wire
from core.dc_results import parse_dc_results, parse_sweep
from core.dc_sweep import Sweep
from core.library import definition
from core.netlist import generate_netlist
from core.operating_point import run_dc_sweep, run_operating_point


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


def voltage_pair():
    base = Layer(name="Base", z=0)

    def part(kind, ref, **values):
        return definition(f"builtin.{kind}.v1").create(
            reference=ref, x=0, y=0, layer_id=base.id, values_si=values
        )

    a = part("dc_voltage", "V_A", dc=2)
    b = part("dc_voltage", "vBias", dc=1)
    r = part("resistor", "R1", resistance=3000)
    g = part("ground", "GND1")
    return base, a, b, r, g


def test_multiple_sources_and_reversed_polarity(tmp_path):
    base, a, b, r, g = voltage_pair()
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
        raw = f"""Title: * PieSPICE 3D {divider.revision}
Plotname: Operating Point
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
    assert not report["passed"] and "readings" not in report and "mapping" not in report
    assert report["message"]
    assert report["failure"]["stage"] == "results"
    assert report["failure"]["code"] == "invalid_output"
    assert json.loads((tmp_path / report["job"] / "report.json").read_bytes()) == report


def test_voltage_and_signed_devices_by_uuid(tmp_path, divider):
    source, ground, upper, lower = divider.components
    report = run_operating_point(divider, tmp_path)
    mapping = report["mapping"]
    assert mapping["revision"] == report["revision"] == divider.revision
    assert mapping["circuit_id"] == divider.id
    assert mapping["schema_version"] == 1
    keys = mapping["voltage_by_id"]
    assert keys[ground.id] == keys[ground.terminals[0].id] == "0"
    assert keys[source.terminals[1].id] == keys[lower.terminals[1].id] == "0"
    assert keys[source.terminals[0].id] == keys[upper.terminals[0].id] == "v(n1)"
    assert keys[upper.terminals[1].id] == keys[lower.terminals[0].id] == "v(n2)"
    for wire in divider.wires:
        assert keys[wire.id] == keys[wire.start_id] == keys[wire.end_id]
    assert {keys[via.id] for via in divider.vias} == {"0", "v(n1)"}
    for via in divider.vias:
        assert {keys[pad] for pad in via.junction_ids} == {keys[via.id]}
    assert set(mapping["devices"]) == {upper.id, lower.id, source.id}
    for part, drop, amps in [(upper, 0.05, 5e-6), (lower, 0.15, 5e-6), (source, 0.2, -5e-6)]:
        entry = mapping["devices"][part.id]
        assert entry["terminal_ids"] == [t.id for t in part.terminals]
        assert entry["voltage_v"] == pytest.approx(drop, rel=1e-10, abs=1e-15)
        assert entry["current_a"] == pytest.approx(amps, rel=1e-10, abs=1e-15)
        assert entry["current_vector"] == ("i(v1)" if part is source else None)


def test_relabel_and_reorder_keep_device_identity(tmp_path, divider):
    v, g, r, s = divider.components
    original = run_operating_point(divider, tmp_path)["mapping"]
    renamed = replace(
        divider,
        components=(s, replace(r, reference="R_Z"), g, replace(v, reference="v_Bias")),
        wires=divider.wires[::-1],
        layers=divider.layers[::-1],
    )
    updated = run_operating_point(renamed, tmp_path)["mapping"]
    assert updated["revision"] != original["revision"]
    assert updated["voltage_by_id"][r.terminals[0].id] == "v(n2)"
    assert updated["voltage_by_id"][r.terminals[1].id] == "v(n1)"
    assert updated["devices"][v.id]["current_vector"] == "i(v_bias)"
    for part in (v, r, s):
        for field in ("voltage_v", "current_a"):
            assert updated["devices"][part.id][field] == pytest.approx(
                original["devices"][part.id][field], rel=1e-10, abs=1e-15
            )


def test_rewiring_splits_ground_and_omits_unused_conductor(tmp_path, divider):
    _, _, _, lower = divider.components
    pin = lower.terminals[1].id
    stray = Junction(layer_id=lower.layer_id, x=8, y=8)
    label = Net(name="0", anchor_id=pin)
    unused = Net(name="unwired", anchor_id=stray.id)
    cut = replace(
        divider,
        wires=divider.wires[:-1],
        junctions=(*divider.junctions, stray),
        nets=(label, unused),
    )
    report = run_operating_point(cut, tmp_path)
    keys = report["mapping"]["voltage_by_id"]
    assert keys[pin] == keys[label.id] == "v(n3)"
    assert report["readings"][keys[pin]] == pytest.approx(0.2)
    assert {unused.id, stray.id, divider.wires[-1].id}.isdisjoint(keys)
    assert report["mapping"]["devices"][lower.id]["current_a"] == pytest.approx(0, abs=1e-15)


def test_reversed_resistor_pin_order_changes_sign(tmp_path, divider):
    v, g, r, s = divider.components
    changed = replace(
        r,
        terminals=tuple(
            replace(terminal, name=name)
            for terminal, name in zip(r.terminals[::-1], ("1", "2"), strict=True)
        ),
    )
    circuit = replace(divider, components=(v, g, changed, s))
    device = run_operating_point(circuit, tmp_path)["mapping"]["devices"][r.id]
    assert device["terminal_ids"] == [p.id for p in r.terminals[::-1]]
    assert device["voltage_v"] == pytest.approx(-0.05)
    assert device["current_a"] == pytest.approx(-5e-6, abs=1e-15)


def test_parse_reordered_vectors_and_reject_wrong_revision(tmp_path, divider):
    path = tmp_path / "op.raw"
    path.write_text(
        f"""Title: * PieSPICE 3D {divider.revision}
Plotname: Operating Point
Flags: real
No. Variables: 3
No. Points: 1
Variables:
0 I(V1) current
1 V(N2) voltage
2 V(N1) voltage
Values:
0 -5e-6
0.15
0.2
""",
        encoding="ascii",
    )
    netlist = generate_netlist(divider)
    readings, mapping = parse_dc_results(path, divider, netlist)
    assert readings == {"i(v1)": -5e-6, "v(n1)": 0.2, "v(n2)": 0.15}
    source, *rest = divider.components
    assert mapping["devices"][source.id]["current_a"] == -5e-6
    # Identical vectors and revision-independent deck, different component identity.
    replacement = replace(divider, components=(replace(source, id=str(uuid4())), *rest))
    assert generate_netlist(replacement).text == netlist.text
    with pytest.raises(ngspice.SolverError, match="revisions differ"):
        parse_dc_results(path, replacement, netlist)
    with pytest.raises(ngspice.SolverError, match="submitted circuit revision"):
        parse_dc_results(path, replacement, generate_netlist(replacement))


def test_real_singular_deck_is_rejected_by_adapter(tmp_path):
    # The editor's wiring checks normally prevent an isolated island. Test the
    # adapter independently, including versions that finish via a fallback.
    deck = "* singular test\nV1 n1 0 1\nR1 n2 n3 1000\n.options filetype=ascii\n.op\n.end\n"
    folder = tmp_path / "singular"
    with pytest.raises(ngspice.SolverError) as error:
        ngspice.run_batch(ngspice.find_solver(), deck, folder, save_op=True)
    assert error.value.code == "singular_matrix"
    assert (
        error.value.exit_code == json.loads((folder / "process.json").read_bytes())["exit_code"]
    )
    assert (folder / "input.cir").read_text() == deck


@pytest.mark.parametrize(
    ("stream", "diagnostic", "status", "code", "target"),
    [
        ("stdout", "DC solution failed -", 0, "convergence", None),
        ("stderr", "doAnalyses: OP: Timestep too small", 1, "convergence", None),
        ("stdout", "No convergence in DC analysis", 0, "convergence", None),
        ("stderr", "Iteration limit reached", 0, "convergence", None),
        ("stderr", "Warning: Dynamic gmin stepping failed", 0, "convergence", None),
        ("stdout", "Warning: source stepping failed", 0, "convergence", None),
        ("stdout", "run simulation(s) aborted", 0, "aborted", None),
        ("stderr", "Fatal error: simulation interrupted", 1, "solver_error", None),
        ("stderr", "  warning: value adjusted", 0, "solver_warning", None),
        ("stderr", "singular matrix: check node private/path", 0, "singular_matrix", None),
        ("stderr", "Singular matrix: check node l1#branch", 1, "singular_matrix", "L1#BRANCH"),
        ("stderr", "Singular matrix: check node v1#branch", 1, "singular_matrix", "V1#BRANCH"),
        (
            "stderr",
            "Warning: singular matrix: check node n2\nNote: Transient op finished successfully",
            0,
            "singular_matrix",
            "N2",
        ),
    ],
)
def test_reject_process_diagnostics_even_with_complete_raw_data(
    tmp_path, divider, monkeypatch, stream, diagnostic, status, code, target
):
    original = subprocess.run

    def inject(args, **kwargs):
        process = original(args, **kwargs)
        if "-b" in args:
            kwargs[stream].write(f"\n{diagnostic}\nprivate/path\n".encode())
            process.returncode = status
        return process

    monkeypatch.setattr(subprocess, "run", inject)
    report = run_operating_point(divider, tmp_path)
    assert not report["passed"] and "readings" not in report and "mapping" not in report
    assert report["failure"] == {
        "code": code,
        "stage": "dc",
        "exit_code": status,
        "target": target,
    }
    assert "private/path" not in json.dumps(report)
    job = tmp_path / report["job"]
    assert json.loads((job / "report.json").read_bytes()) == report
    assert diagnostic in (job / "dc" / f"{stream}.log").read_text(errors="replace")
    # The underlying simulation produced real, parseable output. It must stay local.
    readings, _ = parse_dc_results(job / "dc" / "op.raw", divider, generate_netlist(divider))
    assert readings["v(n2)"] == pytest.approx(0.15)


def test_dc_timeout_preserves_evidence_and_clean_retry(tmp_path, monkeypatch, divider):
    original = subprocess.run

    def timeout(args, **kwargs):
        if "-b" in args:
            kwargs["stderr"].write(b"partial log")
            raise subprocess.TimeoutExpired(args, kwargs["timeout"])
        return original(args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(subprocess, "run", timeout)
        failed = run_operating_point(divider, tmp_path)
    assert failed["failure"]["code"] == "timeout"
    assert failed["failure"]["stage"] == "dc"
    assert not failed["passed"] and "readings" not in failed and "mapping" not in failed
    job = tmp_path / failed["job"]
    assert (job / "dc" / "stderr.log").read_bytes() == b"partial log"
    assert json.loads((job / "dc" / "process.json").read_bytes())["status"] == "timeout"
    retry = run_operating_point(divider, tmp_path)
    assert retry["passed"] and "failure" not in retry and retry["job"] != failed["job"]
    assert json.loads((job / "report.json").read_bytes()) == failed


@pytest.mark.parametrize("reverse", [False, True])
def test_lc_divider_op_and_branch_order(tmp_path, reverse):
    path = Path(__file__).parents[1] / "examples" / "two-layer-lc-divider.piespice.json"
    model = Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))
    parts = {p.reference: p for p in model.components}
    coil, cap = parts["L1"], parts["C1"]
    if reverse:
        # Reverse the leads electrically without changing the numbered pins.
        a, b = (t.id for t in coil.terminals)
        swap = {a: b, b: a}
        model = replace(
            model,
            wires=tuple(
                replace(
                    w,
                    start_id=swap.get(w.start_id, w.start_id),
                    end_id=swap.get(w.end_id, w.end_id),
                )
                for w in model.wires
            ),
        )
    deck = generate_netlist(model)
    if not reverse:
        assert deck.text.splitlines() == [
            "* PieSPICE 3D",
            "C1 N1 0 0.000001",
            "L1 N2 N3 0.001",
            "R1 N3 N1 10000",
            "R2 N1 0 30000",
            "V1 N2 0 DC 0.2",
            ".end",
        ]
    report = run_operating_point(model, tmp_path)
    assert report["passed"] and not report["warnings"], report
    current = 0.2 / (10000 + 30000)
    expected = -current if reverse else current
    assert report["readings"] == pytest.approx(
        {
            "v(n1)": 30000 * current,
            "v(n2)": 0.2,
            "v(n3)": 0.2,
            "i(l1)": expected,
            "i(v1)": -current,
        },
        rel=1e-10,
        abs=1e-15,
    )
    devices = report["mapping"]["devices"]
    assert devices[cap.id]["current_a"] == 0 and devices[cap.id]["current_vector"] is None
    assert devices[cap.id]["voltage_v"] == pytest.approx(0.15, rel=1e-10, abs=1e-15)
    assert abs(devices[coil.id]["voltage_v"]) <= 1e-15
    assert devices[coil.id]["current_vector"] == "i(l1)"
    assert devices[coil.id]["current_a"] == report["readings"]["i(l1)"]
    raw = tmp_path / report["job"] / "dc" / "op.raw"
    raw.write_bytes(raw.read_bytes().replace(b"i(l1)", b"i(c1)"))
    with pytest.raises(ngspice.SolverError, match="variables"):
        parse_dc_results(raw, model, deck)


@pytest.fixture
def controlled_sources():
    path = Path(__file__).parents[1] / "examples" / "controlled-sources.piespice.json"
    return Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))


@pytest.mark.parametrize(
    ("bias", "gain_sign"), [(1e-3, 1), (-2e-3, 1), (1e-3, -1), (1e-3, 0), (0, 1)]
)
def test_controlled_sources_dc(tmp_path, controlled_sources, bias, gain_sign):
    # I drives 1 kΩ in series with a zero-volt sense source. Each output has a 1 kΩ load.
    def setting(part):
        if part.reference not in {"I1", "E1", "G1", "F1", "H1"}:
            return part
        param = part.parameters[0]
        value = bias if part.reference == "I1" else gain_sign * param.value_si
        return replace(part, parameters=(replace(param, value_si=value),))

    model = replace(
        controlled_sources, components=tuple(map(setting, controlled_sources.components))
    )
    assert Circuit.from_json(model.to_json()) == model
    if bias == 1e-3 and gain_sign == 1:
        assert generate_netlist(model).text.splitlines() == [
            "* PieSPICE 3D",
            "E1 N1 0 N2 0 2",
            "F1 N3 0 V1 3",
            "G1 N4 0 N2 0 0.002",
            "H1 N5 0 V1 4000",
            "I1 0 N2 DC 0.001",
            "R1 N2 N6 1000",
            "R2 N1 0 1000",
            "R3 N4 0 1000",
            "R4 N3 0 1000",
            "R5 N5 0 1000",
            "V1 N6 0 DC 0",
            ".end",
        ]
    report = run_operating_point(model, tmp_path)
    assert report["passed"] and not report["warnings"], report
    scaled = gain_sign * bias
    # Positive output current flows from the load node towards ground.
    expected = {
        "E1": (2000 * scaled, -2 * scaled, "i(e1)"),
        "G1": (-2000 * scaled, 2 * scaled, None),
        "F1": (-3000 * scaled, 3 * scaled, None),
        "H1": (4000 * scaled, -4 * scaled, "i(h1)"),
        "I1": (-1000 * bias, bias, None),
        "V1": (0, bias, "i(v1)"),
    }
    power = 0
    for part in model.components:
        if part.kind == "builtin.ground.v1":
            continue
        device = report["mapping"]["devices"][part.id]
        assert device["terminal_ids"] == [t.id for t in part.terminals]
        power += device["voltage_v"] * device["current_a"]
        if part.reference in expected:
            volts, amps, vector = expected[part.reference]
            assert device["current_vector"] == vector
            assert device["voltage_v"] == pytest.approx(volts, rel=1e-10, abs=1e-15)
            assert device["current_a"] == pytest.approx(amps, rel=1e-10, abs=1e-15)
    assert abs(power) < 1e-15


def test_controlled_source_feedback(tmp_path):
    layer = Layer(name="Feedback", z=0)

    def part(kind, ref, control=None, **values):
        return definition("builtin." + kind + ".v1").create(
            reference=ref, layer_id=layer.id, control_id=control, values_si=values, x=0, y=0
        )

    ground = part("ground", "GND1")
    g = ground.terminals[0]

    def join(a, b):
        return Wire(start_id=a.id, end_id=b.id)

    # The H equation sets the current of V. Treating both as fixed voltage sources
    # would incorrectly reject this feedback loop.
    v = part("dc_voltage", "V1", dc=1)
    h = part("ccvs", "H1", v.id, transresistance=1000)
    model = Circuit(
        layers=(layer,),
        components=(ground, h, v),
        wires=(
            join(v.terminals[0], h.terminals[0]),
            join(v.terminals[1], g),
            join(h.terminals[1], g),
        ),
    )
    result = run_operating_point(model, tmp_path)
    assert result["readings"] == pytest.approx(
        {"v(n1)": 1, "i(v1)": 0.001, "i(h1)": -0.001}, rel=1e-10, abs=1e-15
    )
    # Two cross-coupled G devices. KCL at node 1 forces node 2 to -1 V.
    a = part("vccs", "G1", transconductance=1)
    b = part("vccs", "G2", transconductance=1)
    i = part("dc_current", "I1", dc=1)
    model = Circuit(
        layers=(layer,),
        components=(ground, a, b, i),
        wires=(
            join(a.terminals[0], b.terminals[2]),
            join(b.terminals[0], a.terminals[2]),
            join(i.terminals[0], a.terminals[0]),
            join(i.terminals[1], g),
            *(join(p.terminals[k], g) for p in (a, b) for k in (1, 3)),
        ),
    )
    result = run_operating_point(model, tmp_path)
    assert result["readings"] == pytest.approx({"v(n1)": 0, "v(n2)": -1}, rel=1e-10, abs=1e-15)


@pytest.fixture
def semiconductor_bias():
    path = Path(__file__).parents[1] / "examples" / "semiconductor-bias.piespice.json"
    return Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))


def test_semiconductor_bias_and_raw_vectors(tmp_path, semiconductor_bias):
    model = semiconductor_bias
    result = run_operating_point(model, tmp_path)
    assert result["passed"] and not result["warnings"], result
    # Ideal junction, forward active BJT and long-channel saturation.
    thermal = 1.380649e-23 * 300.15 / 1.602176634e-19
    junction = math.expm1(0.6 / thermal)
    saturation = 0.5 * 1e-4 * 10 * (1 - 0.5) ** 2
    expected = {
        "D1": (0.6, 1e-14 * junction, "id"),
        "Q1": (1, 1e-15 * junction, "ic"),
        "Q2": (-1, -1e-15 * junction, "ic"),
        "M1": (1, saturation, "id"),
        "M2": (-1, -saturation, "id"),
    }
    for part in model.components:
        if part.reference not in expected:
            continue
        volts, amps, quantity = expected[part.reference]
        device = result["mapping"]["devices"][part.id]
        assert device["terminal_ids"] == [t.id for t in part.terminals]
        assert device["current_vector"] == f"i(@{part.reference.lower()}[{quantity}])"
        assert device["voltage_v"] == pytest.approx(volts, abs=1e-12)
        assert device["current_a"] == pytest.approx(amps, rel=1e-4, abs=2e-12)
    devices = {
        p.reference: result["mapping"]["devices"][p.id]
        for p in model.components
        if len(p.terminals) > 1
    }
    # Each via feeds a BJT collector from the rail shared by a MOSFET.
    for rail in ("1", "2"):
        assert abs(sum(devices[key + rail]["current_a"] for key in "VMQ")) < 3e-12
    folder = tmp_path / result["job"] / "dc"
    raw = folder / "op.raw"
    raw.write_bytes(raw.read_bytes().replace(b"@q1[ic]", b"@q1[ib]"))
    with pytest.raises(ngspice.SolverError, match="variables"):
        parse_dc_results(raw, model, generate_netlist(model))


@pytest.mark.parametrize(
    ("ref", "key", "value", "reading", "ratio"),
    [
        ("M1", "w", 20e-6, "M1", 2),
        ("M2", "kp", 5e-5, "M2", 0.5),
        ("Q2", "bf", 200, "V4", 0.5),
        ("Q1", "is", 2e-15, "Q1", 2),
        ("D1", "is", 2e-14, "D1", 2),
    ],
)
def test_semiconductor_parameter_response(
    tmp_path, semiconductor_bias, ref, key, value, reading, ratio
):
    original = semiconductor_bias

    def edit(p):
        if p.reference != ref:
            return p
        return replace(
            p,
            parameters=tuple(
                replace(v, value_si=value) if v.name == key else v for v in p.parameters
            ),
        )

    changed = replace(original, components=tuple(map(edit, original.components)))
    assert changed.revision != original.revision
    uid = next(p.id for p in original.components if p.reference == reading)

    def current(model):
        report = run_operating_point(model, tmp_path)
        assert report["passed"], report
        return report["mapping"]["devices"][uid]["current_a"]

    assert current(changed) == pytest.approx(current(original) * ratio, rel=1e-5, abs=3e-12)


def test_semiconductor_reverse_bias_and_cutoff(tmp_path, semiconductor_bias):
    def bias(part):
        values = {"V1": 0.2, "V2": -0.2, "V3": -0.2, "V4": 0}
        if part.reference not in values:
            return part
        return replace(
            part, parameters=(replace(part.parameters[0], value_si=values[part.reference]),)
        )

    model = replace(
        semiconductor_bias, components=tuple(map(bias, semiconductor_bias.components))
    )
    result = run_operating_point(model, tmp_path)
    assert result["passed"], result
    currents = {
        p.reference: result["mapping"]["devices"][p.id]["current_a"]
        for p in model.components
        if len(p.terminals) > 1
    }
    assert -1e-12 < currents["D1"] < 0
    for name in ("M1", "M2", "Q1", "Q2"):
        assert abs(currents[name]) < 1e-12


@pytest.mark.parametrize("start,stop,step", [(-0.3, 0.3, 0.1), (1, 0, -0.125), (0, 1, 0.001)])
def test_voltage_sweep(tmp_path, divider, start, stop, step):
    source = divider.components[0]
    spec = Sweep(source.id, start, stop, step)
    original = divider.to_json()
    result = run_dc_sweep(divider, spec, tmp_path)
    assert result["passed"] and result["analysis"] == ".dc", result.get("message")
    assert result["unit"] == "V" and not result["warnings"]
    assert result["revision"] == divider.revision and divider.to_json() == original
    job = tmp_path / result["job"]
    assert json.loads((job / "report.json").read_bytes()) == result
    assert (job / "circuit.json").read_text(encoding="utf8") == original
    assert (
        (job / "dc" / "input.cir").read_text().endswith(f".dc V1 {start} {stop} {step}\n.end\n")
    )
    assert len(result["points"]) == round((stop - start) / step) + 1
    for index, point in enumerate(result["points"]):
        value = start + index * step
        assert point["value_si"] == pytest.approx(value, abs=2e-14)
        assert point["readings"] == pytest.approx(
            {"v(n1)": value, "v(n2)": 0.75 * value, "i(v1)": -value / 40_000},
            rel=1e-10,
            abs=1e-15,
        )
        assert point["mapping"]["devices"][source.id]["voltage_v"] == pytest.approx(
            value, abs=2e-14
        )


def test_current_sweep_and_controls(tmp_path, controlled_sources):
    model = controlled_sources
    ids = {p.reference: p.id for p in model.components}
    result = run_dc_sweep(model, Sweep(ids["I1"], 1e-3, -1e-3, -5e-4), tmp_path)
    assert result["passed"] and result["unit"] == "A", result
    for amps, point in zip([1e-3, 5e-4, 0, -5e-4, -1e-3], result["points"], strict=True):
        assert point["value_si"] == pytest.approx(amps, abs=1e-15)
        devices = point["mapping"]["devices"]
        assert devices[ids["I1"]]["current_a"] == point["value_si"]
        assert devices[ids["F1"]]["current_a"] == pytest.approx(3 * amps)
        assert devices[ids["H1"]]["voltage_v"] == pytest.approx(4000 * amps)


def test_semiconductor_sweep_matches_separate_operating_points(tmp_path, semiconductor_bias):
    model = semiconductor_bias
    source = next(p for p in model.components if p.reference == "V3")
    result = run_dc_sweep(model, Sweep(source.id, 0, 0.6, 0.1), tmp_path)
    assert result["passed"] and len(result["points"]) == 7, result
    for point in result["points"]:
        bias = replace(source.parameters[0], value_si=point["value_si"])
        edited = replace(
            model,
            components=tuple(
                replace(p, parameters=(bias,)) if p.id == source.id else p
                for p in model.components
            ),
        )
        op = run_operating_point(edited, tmp_path)
        assert point["readings"] == pytest.approx(op["readings"], rel=1e-6, abs=3e-12)


@pytest.mark.parametrize(
    "start,stop,step",
    [
        (0, 1, 0),
        (0, 0, 1),
        (2, 1, 1),
        (0, 1, -1),
        (0, 1, 0.3),
        (0, 1, 0.9999999999),
        (0, 1, 1e-5),
        (1e12, 1e12 + 1, 0.5),
        (0, 1e-32, 1e-32),
        (0, 1, True),
        (0, 1, "1"),
        (0, 1, math.inf),
    ],
)
def test_sweep_rejects_invalid_grid(tmp_path, divider, start, stop, step):
    with pytest.raises(ModelError):
        run_dc_sweep(divider, Sweep(divider.components[0].id, start, stop, step), tmp_path)
    assert not list(tmp_path.iterdir())


def test_sweep_rejects_invalid_source(tmp_path, divider):
    for uid in ("V1", "V1\n.end", divider.components[1].id):
        with pytest.raises(ModelError, match="independent"):
            run_dc_sweep(divider, Sweep(uid, 0, 1, 1), tmp_path)
    assert not list(tmp_path.iterdir())


def test_sweep_results_require_the_whole_requested_grid(tmp_path, divider):
    spec = Sweep(divider.components[0].id, 0, 1, 0.5)
    result = run_dc_sweep(divider, spec, tmp_path)
    path = tmp_path / result["job"] / "dc" / "op.raw"
    netlist = generate_netlist(divider)
    with pytest.raises(ngspice.SolverError, match="revision"):
        parse_sweep(path, divider, netlist, replace(spec, step=0.25).checked(divider))
    raw = path.read_text()
    header, body = raw.split("Values:\n")
    fields = body.split()
    for broken in (
        raw.replace("v(v-sweep)", "v(bias)"),
        raw.replace("voltage", "current", 1),
        raw + " 1",
        raw[: raw.rfind(fields[-1])],
        header + "Values:\n" + " ".join(fields[:7] + ["0.4"] + fields[8:]),
        header + "Values:\n" + " ".join(fields[:6] + ["0.4"] + fields[7:]),
        header + "Values:\n" + " ".join(fields[:5] + ["2"] + fields[6:]),
        header + "Values:\n" + " ".join(fields[:-1] + ["NaN"]),
    ):
        path.write_text(broken)
        with pytest.raises(ngspice.SolverError):
            parse_sweep(path, divider, netlist, spec.checked(divider))


def test_sweep_failure_has_no_partial_results(tmp_path, divider, monkeypatch):
    monkeypatch.setenv("NGSPICE", str(tmp_path / "missing-solver"))
    result = run_dc_sweep(divider, Sweep(divider.components[0].id, 0, 1, 1), tmp_path)
    assert not result["passed"] and "points" not in result
    assert result["failure"]["code"] == "missing_solver"
    assert result["command"] == ".dc V1 0 1 1"


def test_sweep_small_voltage_on_biased_node(tmp_path):
    base, a, b, r, g = voltage_pair()
    model = Circuit(
        layers=(base,),
        components=(a, b, r, g),
        wires=tuple(
            Wire(start_id=p.id, end_id=q.id)
            for p, q in (
                (a.terminals[0], r.terminals[0]),
                (g.terminals[0], r.terminals[1]),
                (a.terminals[1], b.terminals[1]),
                (b.terminals[0], g.terminals[0]),
            )
        ),
    )
    result = run_dc_sweep(model, Sweep(a.id, 0, 2e-6, 1e-6), tmp_path)
    assert result["passed"], result
    for point in result["points"]:
        expected = -1 + point["value_si"]
        assert point["readings"]["v(n1)"] == pytest.approx(expected, abs=1e-14)
        assert point["mapping"]["devices"][a.id]["voltage_v"] == pytest.approx(
            point["value_si"], abs=1e-14
        )

    # Far below the precision available at this common bias, fail closed.
    tiny = run_dc_sweep(model, Sweep(a.id, 0, 2e-16, 1e-16), tmp_path)
    assert not tiny["passed"] and "points" not in tiny


def test_sweep_size_budget_precedes_solver(tmp_path, divider):
    model = replace(
        divider,
        junctions=divider.junctions
        + tuple(Junction(x=x, y=0, layer_id=divider.layers[0].id) for x in range(150)),
    )
    with pytest.raises(ModelError, match="Too many sweep results"):
        run_dc_sweep(model, Sweep(model.components[0].id, 0, 1, 0.001), tmp_path)
    assert not list(tmp_path.iterdir())
