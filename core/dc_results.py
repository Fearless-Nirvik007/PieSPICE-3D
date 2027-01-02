"""Read a revision-bound DC raw file and associate its values with circuit identities."""

import math
import re
from pathlib import Path

from .circuit import Circuit
from .netlist import Netlist
from .ngspice import SolverError


def dc_title(revision: str) -> str:
    return "* PieSPICE 3D " + revision


def _single_point(path: Path, expected: dict[str, str], revision: str) -> dict[str, float]:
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
    titles = [line for line in header.splitlines() if line.lower().startswith("title:")]
    if (
        len(titles) != 1
        or titles[0].split(":", 1)[1].strip().lower() != dc_title(revision).lower()
    ):
        raise SolverError("DC output does not match the submitted circuit revision.")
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


def parse_dc_results(path: Path, circuit: Circuit, netlist: Netlist) -> tuple[dict, dict]:
    """Return the original SI vectors and their mapping for this exact input revision."""
    if netlist.revision != circuit.revision:
        raise SolverError("Netlist and circuit revisions differ.")
    expected = {f"v({name.lower()})": "voltage" for name in netlist.nodes}
    for part in sorted(circuit.components, key=lambda p: p.reference.upper()):
        if part.kind in ("builtin.dc_voltage.v1", "builtin.inductor.v1"):
            expected[f"i({part.reference.lower()})"] = "current"

    readings = _single_point(path, expected, netlist.revision)
    voltage_by_id = {
        uid: "0" if node == "0" else f"v({node.lower()})" for uid, node in netlist.node_by_id
    }
    potentials = {"0": 0.0, **readings}
    devices = {}
    for part in sorted(circuit.components, key=lambda p: p.id):
        if part.kind == "builtin.ground.v1":
            continue
        pins = [pin.id for pin in part.terminals]
        a, b = (potentials[voltage_by_id[pin]] for pin in pins)
        drop = a - b
        if part.kind in ("builtin.dc_voltage.v1", "builtin.inductor.v1"):
            vector = f"i({part.reference.lower()})"
            current = readings[vector]
        elif part.kind == "builtin.capacitor.v1":
            vector = None
            current = 0.0  # Ideal open circuit in a steady DC operating point.
        elif part.kind == "builtin.resistor.v1":
            vector = None
            current = drop / part.parameters[0].value_si
            if current == 0 and drop != 0:
                raise SolverError("Calculated resistor current underflowed.")
        else:
            raise SolverError("Unsupported DC device.")
        if not math.isfinite(drop) or not math.isfinite(current):
            raise SolverError("Device reading outside the numeric range.")
        devices[part.id] = {
            "terminal_ids": pins,
            "voltage_v": drop,
            "current_a": current,
            "current_vector": vector,
        }

    return readings, {
        "schema_version": 1,
        "circuit_id": circuit.id,
        "revision": netlist.revision,
        "voltage_by_id": voltage_by_id,
        "devices": devices,
    }
