"""Map revision-bound real or complex solver values to circuit identities."""

import math
import re
from pathlib import Path

from .ac import Spectrum
from .circuit import Circuit
from .dc_sweep import Grid
from .netlist import Netlist
from .ngspice import SolverError
from .transient import Timeline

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


def device_vectors(circuit: Circuit, *, transient=False) -> dict[str, str]:
    """Names for ngspice .save, only after the netlist has checked references."""
    keys = _SEMICONDUCTOR_CURRENTS
    if transient:
        keys = {**keys, "builtin.capacitor.v1": "i", "builtin.dc_current.v1": "current"}
    return {
        part.id: f"@{part.reference.lower()}[{keys[part.kind]}]"
        for part in sorted(circuit.components, key=lambda p: p.reference.upper())
        if part.kind in keys
    }


def dc_title(revision: str) -> str:
    return "* PieSPICE 3D " + revision


def _scalar(token: str) -> float:
    if not re.fullmatch(r"[+-]?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?", token):
        raise SolverError("Invalid solver reading.")
    value = float(token)
    if not math.isfinite(value) or (
        value == 0 and any(c in "123456789" for c in token.lower().partition("e")[0])
    ):
        raise SolverError("Solver reading outside the numeric range.")
    return value


def _raw_points(
    path: Path,
    expected: dict[str, str],
    revision: str,
    count_points: int = 1,
    *,
    timeline: Timeline | None = None,
    ac=False,
):
    """Read one complete plot with a known number of sequential points."""
    try:
        if (timeline or ac) and path.stat().st_size > 16 * 1024 * 1024:
            raise SolverError("Solver output exceeds 16 MiB. Shorten the run.")
        text = path.read_bytes().decode("ascii", errors="replace").replace("\r\n", "\n")
    except FileNotFoundError as exc:
        raise SolverError("ngspice produced no solver output file.") from exc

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
        raise SolverError("Solver output does not match the submitted circuit revision.")
    plot = "Operating Point" if count_points == 1 else "DC transfer characteristic"
    if timeline:
        plot = "Transient Analysis"
        numbers = re.findall(r"(?m)^No\. Points:[ \t]*(\d{1,9})[ \t]*$", header)
        if len(numbers) != 1 or not 2 <= int(numbers[0]) <= timeline.limit:
            raise SolverError(
                "Invalid transient sample count. Shorten the run or increase the maximum step."
            )
        count_points = int(numbers[0])
    for key, value in (
        ("Plotname", "AC Analysis" if ac else plot),
        ("Flags", "complex" if ac else "real"),
        ("No. Variables", str(count)),
        ("No. Points", str(count_points)),
    ):
        entries = [
            s.split(":", 1)[1].strip() for s in header.splitlines() if s.startswith(key + ":")
        ]
        if entries != [value]:
            raise SolverError("Unexpected analysis or point count.")
    if len(rows) != count or len(fields) != (count + 1) * count_points:
        raise SolverError("Incomplete or extra solver data.")

    names = []
    seen = set()
    for i, row in enumerate(rows):
        parts = row.lower().split()
        if ac and parts == ["0", "frequency", "frequency", "grid=3"]:
            parts.pop()
        if len(parts) != 3 or parts[0] != str(i):
            raise SolverError("Invalid solver variable list.")
        _, name, quantity = parts
        if name in seen or expected.get(name) != quantity:
            raise SolverError("Solver variables do not match this circuit.")
        seen.add(name)
        names.append(name)
    for index in range(count_points):
        offset = index * (count + 1)
        if fields[offset] != str(index):
            raise SolverError("Invalid data point index.")
        readings = {}
        for i, name in enumerate(names):
            token = fields[offset + i + 1]
            if ac:
                pair = token.split(",")
                if len(pair) != 2:
                    raise SolverError("Expected a complex AC reading.")
                readings[name] = (_scalar(pair[0]), _scalar(pair[1]))
            else:
                readings[name] = _scalar(token)
        yield {key: readings[key] for key in expected}


def expected_vectors(circuit: Circuit, netlist: Netlist, *, transient=False, ac=False):
    if netlist.revision != circuit.revision:
        raise SolverError("Netlist and circuit revisions differ.")
    expected = {f"v({name.lower()})": "voltage" for name in netlist.nodes}
    for part in sorted(circuit.components, key=lambda p: p.reference.upper()):
        if part.kind in _BRANCHES:
            expected[f"i({part.reference.lower()})"] = "current"

    if ac:
        for name in ac_sensors(circuit).values():
            expected[f"i({name})"] = "current"
        return expected
    extra = device_vectors(circuit, transient=transient)
    for name in extra.values():
        expected[f"i({name})"] = "current"
    return expected


def parse_dc_results(path: Path, circuit: Circuit, netlist: Netlist) -> tuple[dict, dict]:
    """Return the original SI vectors and their mapping for this exact input revision."""
    expected = expected_vectors(circuit, netlist)
    (readings,) = _raw_points(path, expected, netlist.revision)
    return readings, _mapping(circuit, netlist, readings)


def parse_sweep(path: Path, circuit: Circuit, netlist: Netlist, grid: Grid) -> list[dict]:
    expected = expected_vectors(circuit, netlist)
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


def parse_transient(
    path: Path, circuit: Circuit, netlist: Netlist, timeline: Timeline
) -> list[dict]:
    expected = expected_vectors(circuit, netlist, transient=True)
    expected["time"] = "time"
    previous = None
    spec = timeline.spec
    tol = timeline.tolerance
    points = []
    raw = _raw_points(path, expected, timeline.identity(netlist.revision), timeline=timeline)
    for readings in raw:
        time = readings.pop("time")
        if previous is None:
            if time < 0 or time < spec.start - tol or (spec.start == 0 and time != 0):
                raise SolverError("Unexpected transient start time.")
        elif time <= previous:
            raise SolverError("Transient times must increase.")
        if time - (previous if previous is not None else spec.start) > timeline.max_step + tol:
            raise SolverError("Transient time gap exceeds the maximum step.")
        mapping = _mapping(circuit, netlist, readings, transient=True)
        pulse = spec.pulse
        if pulse:
            source = mapping["devices"][pulse.source_id]
            common = 0
            if timeline.reference[0].upper() == "V":
                reading = source["voltage_v"]
                common = max(
                    abs(readings.get(mapping["voltage_by_id"][pin], 0.0))
                    for pin in source["terminal_ids"]
                )
            else:
                reading = source["current_a"]
            if not pulse.matches(time, reading, common, tol):
                raise SolverError("Source readings do not match the requested pulse.")
        points.append({"time_s": time, "readings": readings, "mapping": mapping})
        previous = time
    if previous is None or abs(previous - spec.stop) > tol:
        raise SolverError("Transient output did not reach the requested stop time.")
    return points


def ac_sensors(circuit):
    return {
        p.id: "v." + p.reference.lower()
        for p in circuit.components
        if p.kind in _SEMICONDUCTOR_CURRENTS
        or p.kind in {"builtin.dc_current.v1", "builtin.capacitor.v1"}
    }


def parse_ac(path: Path, circuit: Circuit, netlist: Netlist, plan: Spectrum):
    expected = {"frequency": "frequency", **expected_vectors(circuit, netlist, ac=True)}
    raw = _raw_points(path, expected, plan.identity(netlist.revision), plan.raw_count, ac=True)
    points = []
    for values in raw:
        # CKTacDump sets only the real frequency. The batch writer emits
        # a second numeric field for every vector, including this real axis.
        frequency, _ = values.pop("frequency")
        if frequency <= 0:
            raise SolverError("Expected a positive real frequency.")
        components = []
        for axis in range(2):
            readings = {key: value[axis] for key, value in values.items()}
            mapping = _mapping(circuit, netlist, readings, ac=True)
            components.append({"readings": readings, "mapping": mapping})
        real, imag = components
        plan.check_drive(real["mapping"], imag["mapping"])
        points.append({"frequency_hz": frequency, "real": real, "imag": imag})
    plan.check_frequencies([p["frequency_hz"] for p in points])
    return points[::2] if plan.count != plan.raw_count else points


def _mapping(
    circuit, netlist, readings, grid: Grid | None = None, bias=0.0, *, transient=False, ac=False
):
    extra = ac_sensors(circuit) if ac else device_vectors(circuit, transient=transient)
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
            current = readings[vector] * (
                -1 if not ac and part.kind == "builtin.pmos.v1" else 1
            )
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
