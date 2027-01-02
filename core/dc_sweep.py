"""One linear sweep of a checked independent DC source, with inclusive endpoints."""

import hashlib
import math
from dataclasses import dataclass

from .circuit import MAX_INTEGER, Circuit, ModelError, load_json
from .netlist import spice_number

UNITS = {"builtin.dc_voltage.v1": "V", "builtin.dc_current.v1": "A"}


@dataclass(frozen=True, slots=True)
class Sweep:
    source_id: str
    start: float
    stop: float
    step: float

    @classmethod
    def request(cls, body: str) -> tuple[Circuit, "Sweep"]:
        data = load_json(body)
        if type(data) is not dict or data.keys() != {"circuit", "sweep"}:
            raise ModelError("Expected circuit and sweep")
        spec = data["sweep"]
        if type(spec) is not dict or spec.keys() != {"source_id", "start", "stop", "step"}:
            raise ModelError("Invalid sweep settings")
        return Circuit.from_record(data["circuit"]), cls(**spec)

    def checked(self, circuit: Circuit) -> "Grid":
        part = next((p for p in circuit.components if p.id == self.source_id), None)
        if not part or part.kind not in UNITS:
            raise ModelError("Select one independent DC source")
        values = (self.start, self.stop, self.step)
        if any(
            type(v) not in (int, float) or not abs(v) <= MAX_INTEGER or 0 < abs(v) < 1e-30
            for v in values
        ):
            raise ModelError("Invalid DC sweep value")
        if not self.step or self.step * (self.stop - self.start) <= 0:
            raise ModelError("Step must advance from start to stop")
        intervals = (self.stop - self.start) / self.step
        if not 1 <= round(intervals) <= 1000 or abs(intervals - round(intervals)) > 1e-9:
            raise ModelError("Use 2 to 1001 evenly spaced sweep points")
        count = round(intervals) + 1
        # The raw scale is formed by successive floating-point additions.
        scale = max(abs(self.start), abs(self.stop), abs(self.step))
        tolerance = 4 * count * math.ulp(scale)
        if abs(self.start + (count - 1) * self.step - self.stop) > tolerance:
            raise ModelError("Sweep step does not reach the stop value")
        if tolerance > abs(self.step) * 1e-4:
            raise ModelError("Sweep step too small relative to the requested bias")
        size = sum(1 + len(p.terminals) for p in circuit.components)
        size += len(circuit.wires) + len(circuit.junctions) + len(circuit.vias)
        if size * count > 150_000:
            raise ModelError("Too many sweep results. Reduce points or circuit size.")
        command = (
            ".dc " + part.reference + " " + " ".join(spice_number(float(v)) for v in values)
        )
        return Grid(self, count, UNITS[part.kind], tolerance, command)


@dataclass(frozen=True, slots=True)
class Grid:
    spec: Sweep
    count: int
    unit: str
    tolerance: float
    command: str

    def identity(self, revision: str) -> str:
        # Also reject raw files from another source or grid on the same circuit.
        return hashlib.sha256((revision + " " + self.command).encode("ascii")).hexdigest()

    def check_value(self, index: int, actual: float) -> bool:
        expected = self.spec.start + index * self.spec.step
        return abs(actual - expected) <= self.tolerance
