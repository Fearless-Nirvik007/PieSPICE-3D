"""Run a fixed DC operating point on a checked circuit. No user-supplied commands."""

import json
import tempfile
from pathlib import Path

from . import ngspice
from .circuit import Circuit, ModelError
from .dc_results import dc_title, device_vectors, parse_dc_results
from .netlist import generate_netlist
from .ngspice import SolverError


def run_operating_point(circuit: Circuit, root: Path = ngspice.RUNS) -> dict:
    netlist = generate_netlist(circuit)
    if not netlist.nodes:
        raise ModelError("All device terminals are grounded. No unknown DC voltages.")
    _, lines = netlist.text.split("\n", 1)
    vectors = device_vectors(circuit)
    saves = ""
    if vectors:
        saves = ".temp 27\n.options tnom=27\n.save all\n" + "".join(
            f".save {name}\n" for name in vectors.values()
        )
    deck = (
        dc_title(netlist.revision)
        + "\n"
        + lines.removesuffix(".end\n")
        + saves
        + ".options filetype=ascii\n.op\n.end\n"
    )
    root.mkdir(parents=True, exist_ok=True)
    job = Path(tempfile.mkdtemp(dir=root, prefix="op-")).resolve()
    report = {
        "job": job.name,
        "analysis": ".op",
        "revision": netlist.revision,
        "warnings": [item.code for item in netlist.warnings],
        "version": None,
        "passed": False,
    }
    (job / "circuit.json").write_text(circuit.to_json(), encoding="utf8")
    stage = "discovery"
    try:
        solver = ngspice.find_solver()
        stage = "version"
        report["version"] = ngspice.solver_version(solver, job)
        stage = "dc"
        ngspice.run_batch(solver, deck, job / "dc", save_op=True)
        stage = "results"
        readings, mapping = parse_dc_results(job / "dc" / "op.raw", circuit, netlist)
    except SolverError as exc:
        report.update(message=str(exc), failure=exc.failure(stage))
    else:
        report.update(passed=True, readings=readings, mapping=mapping)
    (job / "report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False), encoding="utf8"
    )
    return report
