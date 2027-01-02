"""Read a revision-bound DC raw file and associate its values with circuit identities."""

import math
import re
from pathlib import Path

from .circuit import Circuit
from .dc_sweep import Grid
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


def _raw_points(path: Path, expected: dict[str, str], revision: str, count_points: int = 1):
    """Read one complete real plot with a known number of sequential points."""
    try:
        text = path.read_bytes().decode("ascii", errors="replace").replace("\r\n", "\n")
    except FileNotFoundError as exc:
        raise SolverError("ngspice produced no DC output file.") from exc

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
        ("Plotname", "Operating Point" if count_points == 1 else "DC transfer characteristic"),
        ("Flags", "real"),
        ("No. Variables", str(count)),
        ("No. Points", str(count_points)),
    ):
        entries = [
            s.split(":", 1)[1].strip() for s in header.splitlines() if s.startswith(key + ":")
        ]
        if entries != [value]:
            raise SolverError("Unexpected DC analysis or point count.")
    if len(rows) != count or len(fields) != (count + 1) * count_points:
        raise SolverError("Incomplete or extra DC data.")

    names = []
    seen = set()
    for i, row in enumerate(rows):
        parts = row.lower().split()
        if len(parts) != 3 or parts[0] != str(i):
            raise SolverError("Invalid DC variable list.")
        _, name, quantity = parts
        if name in seen or expected.get(name) != quantity:
            raise SolverError("DC variables do not match this circuit.")
        seen.add(name)
        names.append(name)
    for index in range(count_points):
        offset = index * (count + 1)
        if fields[offset] != str(index):
            raise SolverError("Invalid DC point index.")
        readings = {}
        for i, name in enumerate(names):
            token = fields[offset + i + 1]
            if not re.fullmatch(r"[+-]?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?", token):
                raise SolverError("Invalid DC reading.")
            value = float(token)
            if not math.isfinite(value) or (
                value == 0 and any(c in "123456789" for c in token.lower().partition("e")[0])
            ):
                raise SolverError("DC reading outside the numeric range.")
            readings[name] = value
        yield {key: readings[key] for key in expected}


def _expected(circuit: Circuit, netlist: Netlist):
    if netlist.revision != circuit.revision:
        raise SolverError("Netlist and circuit revisions differ.")
    expected = {f"v({name.lower()})": "voltage" for name in netlist.nodes}
    for part in sorted(circuit.components, key=lambda p: p.reference.upper()):
        if part.kind in _BRANCHES:
            expected[f"i({part.reference.lower()})"] = "current"

    extra = device_vectors(circuit)
    for name in extra.values():
        expected[f"i({name})"] = "current"
    return expected


def parse_dc_results(path: Path, circuit: Circuit, netlist: Netlist) -> tuple[dict, dict]:
    """Return the original SI vectors and their mapping for this exact input revision."""
    expected = _expected(circuit, netlist)
    (readings,) = _raw_points(path, expected, netlist.revision)
    return readings, _mapping(circuit, netlist, readings)


def parse_sweep(path: Path, circuit: Circuit, netlist: Netlist, grid: Grid) -> list[dict]:
    expected = _expected(circuit, netlist)
    axis = "v(v-sweep)" if grid.unit == "V" else "i(i-sweep)"
    expected[axis] = "voltage" if grid.unit == "V" else "current"
    points = []
    raw = _raw_points(path, expected, grid.identity(netlist.revision), grid.count)
    for index, readings in enumerate(raw):
        value = readings.pop(axis)
        if not grid.check_value(index, value):
            raise SolverError("DC sweep scale differs from the requested grid.")
        mapping = _mapping(circuit, netlist, readings, grid, value)
        points.append({"value_si": value, "readings": readings, "mapping": mapping})
    return points


def _mapping(circuit, netlist, readings, grid: Grid | None = None, bias=0.0):
    extra = device_vectors(circuit)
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
        swept = grid is not None and grid.spec.source_id == part.id
        if grid and swept and grid.unit == "V":
            # Each pin is rounded separately before subtracting the common bias.
            scale = max(abs(nodes[0]), abs(nodes[1]), abs(bias))
            limit = 16 * math.ulp(1.0) * scale
            if limit >= abs(grid.spec.step) / 4:
                raise SolverError("Swept voltage steps cannot be resolved at this bias.")
            if abs(drop - bias) > limit:
                raise SolverError("Swept source voltage differs from the DC scale.")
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
            current = bias if swept else part.parameters[0].value_si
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

    return {
        "schema_version": 1,
        "circuit_id": circuit.id,
        "revision": netlist.revision,
        "voltage_by_id": voltage_by_id,
        "devices": devices,
    }
