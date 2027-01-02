"""Run a DC operating point or source sweep on a checked circuit. No user-supplied commands."""

import json
import tempfile
from dataclasses import asdict
from pathlib import Path

from . import ngspice
from .circuit import Circuit, ModelError
from .dc_results import dc_title, device_vectors, parse_dc_results, parse_sweep
from .dc_sweep import Sweep
from .netlist import generate_netlist
from .ngspice import SolverError


def run_operating_point(circuit: Circuit, root: Path = ngspice.RUNS) -> dict:
    return _run(circuit, root, None)


def run_dc_sweep(circuit: Circuit, sweep: Sweep, root: Path = ngspice.RUNS) -> dict:
    return _run(circuit, root, sweep)


def _run(circuit: Circuit, root: Path, sweep: Sweep | None) -> dict:
    netlist = generate_netlist(circuit)
    grid = sweep.checked(circuit) if sweep else None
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
        dc_title(grid.identity(netlist.revision) if grid else netlist.revision)
        + "\n"
        + lines.removesuffix(".end\n")
        + saves
        + ".options filetype=ascii\n"
        + (grid.command if grid else ".op")
        + "\n.end\n"
    )
    root.mkdir(parents=True, exist_ok=True)
    job = Path(tempfile.mkdtemp(dir=root, prefix="dc-" if grid else "op-")).resolve()
    report = {
        "job": job.name,
        "analysis": ".dc" if grid else ".op",
        "revision": netlist.revision,
        "warnings": [item.code for item in netlist.warnings],
        "version": None,
        "passed": False,
    }
    if grid:
        report.update(sweep=asdict(grid.spec), unit=grid.unit, command=grid.command)
    (job / "circuit.json").write_text(circuit.to_json(), encoding="utf8")
    stage = "discovery"
    try:
        solver = ngspice.find_solver()
        stage = "version"
        report["version"] = ngspice.solver_version(solver, job)
        stage = "dc"
        ngspice.run_batch(solver, deck, job / "dc", save_op=True)
        stage = "results"
        path = job / "dc" / "op.raw"
        if grid:
            report.update(points=parse_sweep(path, circuit, netlist, grid))
        else:
            readings, mapping = parse_dc_results(path, circuit, netlist)
            report.update(readings=readings, mapping=mapping)
    except SolverError as exc:
        report.update(message=str(exc), failure=exc.failure(stage))
    else:
        report.update(passed=True)
    (job / "report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False), encoding="utf8"
    )
    return report
