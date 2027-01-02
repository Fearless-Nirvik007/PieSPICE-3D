"""Run a DC, transient or AC analysis on a checked circuit. No user-supplied commands."""

import json
import tempfile
from dataclasses import asdict
from pathlib import Path

from . import ngspice
from .ac import AC
from .circuit import Circuit, ModelError
from .dc_results import (
    dc_title,
    device_vectors,
    expected_vectors,
    parse_ac,
    parse_dc_results,
    parse_sweep,
    parse_transient,
)
from .dc_sweep import Sweep
from .netlist import generate_netlist
from .ngspice import SolverError
from .transient import Transient


def run_operating_point(circuit: Circuit, root: Path = ngspice.RUNS) -> dict:
    return _run(circuit, root, None)


def run_dc_sweep(circuit: Circuit, sweep: Sweep, root: Path = ngspice.RUNS) -> dict:
    return _run(circuit, root, sweep)


def run_transient(circuit: Circuit, transient: Transient, root: Path = ngspice.RUNS) -> dict:
    return _run(circuit, root, None, transient)


def run_ac(circuit: Circuit, ac: AC, root: Path = ngspice.RUNS) -> dict:
    return _run(circuit, root, None, ac=ac)


def _run(
    circuit: Circuit,
    root: Path,
    sweep: Sweep | None,
    transient: Transient | None = None,
    ac: AC | None = None,
) -> dict:
    netlist = generate_netlist(circuit)
    grid = sweep.checked(circuit) if sweep else None
    timeline = transient.checked(circuit) if transient else None
    spectrum = ac.checked(circuit) if ac else None
    plan = spectrum or timeline or grid
    analysis = "ac" if spectrum else "tran" if timeline else "dc" if grid else "op"
    if not netlist.nodes:
        raise ModelError("All device terminals are grounded. No unknown DC voltages.")
    _, lines = netlist.text.split("\n", 1)
    if timeline:
        lines = timeline.apply(lines)
    vectors = device_vectors(circuit, transient=bool(timeline))
    saves = ""
    if spectrum:
        lines = spectrum.apply(lines, expected_vectors(circuit, netlist, ac=True))
        saves = ".temp 27\n.options tnom=27\n"
    elif vectors:
        saves = ".temp 27\n.options tnom=27\n.save all\n" + "".join(
            f".save {name}\n" for name in vectors.values()
        )
    deck = (
        dc_title(plan.identity(netlist.revision) if plan else netlist.revision)
        + "\n"
        + lines.removesuffix(".end\n")
        + saves
        + ".options filetype=ascii\n"
        + (spectrum.executed if spectrum else plan.command if plan else ".op")
        + "\n.end\n"
    )
    root.mkdir(parents=True, exist_ok=True)
    job = Path(tempfile.mkdtemp(dir=root, prefix=analysis + "-")).resolve()
    report = {
        "job": job.name,
        "analysis": "." + analysis,
        "revision": netlist.revision,
        "warnings": [item.code for item in netlist.warnings],
        "version": None,
        "passed": False,
    }
    if timeline:
        report.update(
            transient=asdict(timeline.spec),
            unit="s",
            command=timeline.command,
            drive=timeline.drive,
        )
    if spectrum:
        report.update(
            ac=asdict(spectrum.spec),
            unit="Hz",
            command=spectrum.command,
            executed=spectrum.executed,
            drive=spectrum.drive,
        )
    if grid:
        report.update(sweep=asdict(grid.spec), unit=grid.unit, command=grid.command)
    (job / "circuit.json").write_text(circuit.to_json(), encoding="utf8")
    stage = "discovery"
    try:
        solver = ngspice.find_solver()
        stage = "version"
        report["version"] = ngspice.solver_version(solver, job)
        stage = "ac" if spectrum else "tran" if timeline else "dc"
        if spectrum:
            ngspice.run_batch(solver, deck, job / "ac", ac=True)
        elif timeline:
            ngspice.run_batch(solver, deck, job / "tran", transient=True)
        else:
            ngspice.run_batch(solver, deck, job / "dc", save_op=True)
        stage = "results"
        path = job / "dc" / "op.raw"
        if spectrum:
            report.update(points=parse_ac(job / "ac" / "ac.raw", circuit, netlist, spectrum))
        elif timeline:
            report.update(
                points=parse_transient(job / "tran" / "tran.raw", circuit, netlist, timeline)
            )
        elif grid:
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
