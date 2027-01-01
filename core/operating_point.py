"""Run a fixed DC operating point on a checked circuit. No user-supplied commands."""

import json
import math
import re
import tempfile
from pathlib import Path

from . import ngspice
from .circuit import Circuit, ModelError
from .netlist import generate_netlist
from .ngspice import SolverError


def _single_point(path: Path, expected: dict[str, str]) -> dict[str, float]:
    """Accept only one complete real .op record, keyed by ngspice vector name."""
    try:
        text = path.read_bytes().decode("ascii", errors="replace").replace("\r\n", "\n")
    except FileNotFoundError as exc:
        raise SolverError("ngspice produced no operating-point file.") from exc

    header, _, body = text.partition("\nVariables:\n")
    definitions, _, data = body.partition("\nValues:\n")
    rows = definitions.splitlines()
    fields = data.split()
    count = len(expected)
    for key, value in (
        ("Plotname", "Operating Point"),
        ("Flags", "real"),
        ("No. Variables", str(count)),
        ("No. Points", "1"),
    ):
        entries = [
            s.split(":", 1)[1].strip() for s in header.splitlines() if s.startswith(key + ":")
        ]
        if entries != [value]:
            raise SolverError("Expected one real DC operating point.")
    if len(rows) != count or len(fields) != count + 1 or fields[0] != "0":
        raise SolverError("Incomplete or extra operating-point data.")

    readings = {}
    for i, row in enumerate(rows):
        parts = row.lower().split()
        if len(parts) != 3 or parts[0] != str(i):
            raise SolverError("Invalid operating-point variable list.")
        _, name, quantity = parts
        if name in readings or expected.get(name) != quantity:
            raise SolverError("Operating-point variables do not match this circuit.")
        token = fields[i + 1]
        if not re.fullmatch(r"[+-]?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?", token):
            raise SolverError("Invalid DC reading.")
        value = float(token)
        if not math.isfinite(value) or (
            value == 0 and any(c in "123456789" for c in token.lower().partition("e")[0])
        ):
            raise SolverError("DC reading outside the numeric range.")
        readings[name] = value
    return {key: readings[key] for key in expected}


def run_operating_point(circuit: Circuit, root: Path = ngspice.RUNS) -> dict:
    netlist = generate_netlist(circuit)
    if not netlist.nodes:
        raise ModelError("All device terminals are grounded. No unknown DC voltages.")
    expected = {f"v({name.lower()})": "voltage" for name in netlist.nodes}
    for part in sorted(circuit.components, key=lambda p: p.reference.upper()):
        if part.kind == "builtin.dc_voltage.v1":
            expected[f"i({part.reference.lower()})"] = "current"

    deck = netlist.text.removesuffix(".end\n") + ".options filetype=ascii\n.op\n.end\n"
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
    try:
        solver = ngspice.find_solver()
        report["version"] = ngspice.solver_version(solver, job)
        ngspice.run_batch(solver, deck, job / "dc", save_op=True)
        readings = _single_point(job / "dc" / "op.raw", expected)
    except SolverError as exc:
        report["message"] = str(exc)
    else:
        report.update(passed=True, readings=readings)
    (job / "report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False), encoding="utf8"
    )
    return report
