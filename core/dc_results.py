"""Read a revision-bound DC raw file and associate its values with circuit identities."""

import math
import re
from pathlib import Path

from .circuit import Circuit
from .netlist import Netlist
from .ngspice import SolverError

_BRANCHES = {
    "builtin.dc_voltage.v1",
    "builtin.inductor.v1",
    "builtin.vcvs.v1",
    "builtin.ccvs.v1",
}


_SEMICONDUCTOR_CURRENTS = {
    "builtin.diode.v1": "id",
    "builtin.npn.v1": "ic",
    "builtin.pnp.v1": "ic",
    "builtin.nmos.v1": "id",
    "builtin.pmos.v1": "id",
}


def device_vectors(circuit: Circuit) -> dict[str, str]:
    """Names for ngspice .save, only after the netlist has checked references."""
    return {
        part.id: f"@{part.reference.lower()}[{_SEMICONDUCTOR_CURRENTS[part.kind]}]"
        for part in sorted(circuit.components, key=lambda p: p.reference.upper())
        if part.kind in _SEMICONDUCTOR_CURRENTS
    }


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
        if part.kind in _BRANCHES:
            expected[f"i({part.reference.lower()})"] = "current"

    extra = device_vectors(circuit)
    for name in extra.values():
        expected[f"i({name})"] = "current"
    readings = _single_point(path, expected, netlist.revision)
    voltage_by_id = {
        uid: "0" if node == "0" else f"v({node.lower()})" for uid, node in netlist.node_by_id
    }
    potentials = {"0": 0.0, **readings}
    parts = {part.id: part for part in circuit.components}
    devices = {}
    for part in sorted(circuit.components, key=lambda p: p.id):
        if part.kind == "builtin.ground.v1":
            continue
        pins = [pin.id for pin in part.terminals]
        nodes = [potentials[voltage_by_id[pin]] for pin in pins]
        # Transistor voltages are VCE or VDS. The control pin is second.
        drop = nodes[0] - nodes[2 if part.id in extra and len(nodes) > 2 else 1]
        vector = None
        if part.id in extra:
            vector = f"i({extra[part.id]})"
            # MOS1 reports a type-normalized drain current. Preserve the raw
            # vector and use current entering the drain for Devices and Probe.
            current = readings[vector] * (-1 if part.kind == "builtin.pmos.v1" else 1)
        elif part.kind in _BRANCHES:
            vector = f"i({part.reference.lower()})"
            current = readings[vector]
        elif part.kind == "builtin.dc_current.v1":
            current = part.parameters[0].value_si
        elif part.kind in ("builtin.vccs.v1", "builtin.cccs.v1"):
            if part.kind == "builtin.vccs.v1":
                control = nodes[2] - nodes[3]
            elif part.control_id is not None:
                control = readings[f"i({parts[part.control_id].reference.lower()})"]
            else:
                raise SolverError("Missing controlling voltage source.")
            gain = part.parameters[0].value_si
            current = gain * control
            if current == 0 and control and gain:
                raise SolverError("Controlled current underflowed.")
        elif part.kind == "builtin.capacitor.v1":
            current = 0.0  # Ideal open circuit in a steady DC operating point.
        elif part.kind == "builtin.resistor.v1":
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
