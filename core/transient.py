"""Checked time-domain settings for one native transient analysis."""

import hashlib
import math
from dataclasses import dataclass, fields

from .circuit import MAX_INTEGER, Circuit, ModelError, load_json
from .dc_sweep import UNITS
from .netlist import spice_number

MAX_POINTS = 4096


def _number(v):
    return type(v) in (int, float) and abs(v) <= MAX_INTEGER and (v == 0 or abs(v) >= 1e-30)


def _values(numbers):
    return " ".join(spice_number(float(n)) for n in numbers)


@dataclass(frozen=True, slots=True)
class Pulse:
    source_id: str
    initial: float
    level: float
    delay: float
    rise: float
    fall: float
    width: float
    period: float

    def drive(self, circuit: Circuit, stop: float) -> tuple[str, str]:
        source = next((p for p in circuit.components if p.id == self.source_id), None)
        if not source or source.kind not in UNITS:
            raise ModelError("Select an independent pulse source")
        times = (self.rise, self.fall, self.width, self.period)
        values = (self.initial, self.level, self.delay, *times)
        if not all(map(_number, values)) or not 0 <= self.delay < stop or min(times) <= 0:
            raise ModelError("Invalid pulse levels or times")
        if self.rise + self.fall + self.width > self.period * (1 + 1e-14):
            raise ModelError("Pulse exceeds one period")
        if min(times) < stop * 1e-12 or (stop - self.delay) / self.period > 256:
            raise ModelError("Pulse timing outside transient limits")
        return source.reference, f"DC {_values([self.initial])} PULSE({_values(values)})"

    def matches(self, time: float, reading: float, common: float, tolerance: float) -> bool:
        """Check the solver excitation, allowing for rounded times and node voltages."""
        phase = max(0.0, time - self.delay) % self.period
        end = self.rise + self.width + self.fall
        fraction = max(0, min(1, phase / self.rise, (end - phase) / self.fall))
        change = self.level - self.initial
        expected = self.initial + change * fraction
        limit = 1e-9 * max(abs(self.initial), abs(self.level))
        limit += abs(change) * tolerance / min(self.rise, self.fall)
        limit += 16 * math.ulp(1.0) * common
        return abs(reading - expected) <= limit


@dataclass(frozen=True, slots=True)
class Transient:
    step: float
    stop: float
    start: float = 0
    maximum: float | None = None
    pulse: Pulse | None = None

    @classmethod
    def request(cls, body: str) -> tuple[Circuit, "Transient"]:
        data = load_json(body)
        if type(data) is not dict or data.keys() != {"circuit", "transient"}:
            raise ModelError("Expected circuit and transient settings")
        spec = data["transient"]
        if type(spec) is not dict or spec.keys() != {f.name for f in fields(cls)}:
            raise ModelError("Invalid transient settings")
        pulse = spec["pulse"]
        if pulse is not None:
            if type(pulse) is not dict or pulse.keys() != {f.name for f in fields(Pulse)}:
                raise ModelError("Invalid pulse settings")
            spec["pulse"] = Pulse(**pulse)
        return Circuit.from_record(data["circuit"]), cls(**spec)

    def checked(self, circuit: Circuit) -> "Timeline":
        values = [self.step, self.stop]
        if self.start or self.maximum is not None:
            values.append(self.start)
        if self.maximum is not None:
            values.append(self.maximum)
        if not all(map(_number, [*values, self.start])) or not 0 < self.step <= self.stop:
            raise ModelError("Invalid transient step or stop time")
        if not 0 <= self.start < self.stop or (self.maximum is not None and self.maximum <= 0):
            raise ModelError("Invalid start or maximum step")
        span = self.stop - self.start
        max_step = self.maximum or min(self.step, span / 50)
        size = sum(1 + len(p.terminals) for p in circuit.components)
        size += len(circuit.wires) + len(circuit.junctions) + len(circuit.vias)
        limit = min(MAX_POINTS, 150_000 // max(size, 1))
        if self.stop / max_step > MAX_POINTS or span / max_step > limit - 1:
            raise ModelError("Too many time samples for this circuit")
        ref, drive = self.pulse.drive(circuit, self.stop) if self.pulse else ("", "")
        return Timeline(self, ".tran " + _values(values), ref, drive, max_step, limit)


@dataclass(frozen=True, slots=True)
class Timeline:
    spec: Transient
    command: str
    reference: str
    drive: str
    max_step: float
    limit: int

    def identity(self, revision: str) -> str:
        key = " ".join((revision, self.command, self.reference, self.drive))
        return hashlib.sha256(key.encode("ascii")).hexdigest()

    def apply(self, lines: str) -> str:
        if not self.reference:
            return lines
        rows = lines.splitlines()
        for i, row in enumerate(rows):
            ref, *rest = row.split()
            if ref == self.reference:
                rows[i] = " ".join([ref, *rest[:2], self.drive])
                return "\n".join(rows) + "\n"
        raise ModelError("Pulse source missing from generated circuit")

    @property
    def tolerance(self):
        return 64 * math.ulp(self.spec.stop)
