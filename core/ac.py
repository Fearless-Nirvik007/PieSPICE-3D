"""Small-signal excitation and frequency grid for one checked .ac analysis."""

import cmath
import hashlib
import math
from dataclasses import dataclass, fields

from .circuit import MAX_INTEGER, Circuit, ModelError, load_json
from .dc_sweep import UNITS
from .netlist import spice_number
from .ngspice import SolverError


@dataclass(frozen=True, slots=True)
class AC:
    source_id: str
    magnitude: float
    phase_deg: float
    scale: str
    points: int
    start_hz: float
    stop_hz: float

    @classmethod
    def request(cls, body: str) -> tuple[Circuit, "AC"]:
        data = load_json(body)
        if type(data) is not dict or data.keys() != {"circuit", "ac"}:
            raise ModelError("Expected circuit and AC settings")
        spec = data["ac"]
        if type(spec) is not dict or spec.keys() != {f.name for f in fields(cls)}:
            raise ModelError("Invalid AC settings")
        return Circuit.from_record(data["circuit"]), cls(**spec)

    def checked(self, circuit: Circuit) -> "Spectrum":
        source = next((p for p in circuit.components if p.id == self.source_id), None)
        if not source or source.kind not in UNITS:
            raise ModelError("Select an independent AC source")
        if (
            self.scale not in ("lin", "dec", "oct")
            or type(self.points) is not int
            or not 1 <= self.points <= 4096
        ):
            raise ModelError("Use lin, dec or oct and a positive point count up to 4096")
        values = (self.magnitude, self.phase_deg, self.start_hz, self.stop_hz)
        if any(type(n) not in (int, float) or not abs(n) <= MAX_INTEGER for n in values):
            raise ModelError("Invalid AC value")
        if self.magnitude < 1e-30 or abs(self.phase_deg) > 360:
            raise ModelError("Use a positive AC magnitude and a phase within ±360 degrees")
        a, b = self.start_hz, self.stop_hz
        single = self.scale == "lin" and self.points == 1
        if a < 1e-30 or b < a or single != (a == b):
            raise ModelError("Use increasing positive frequencies, or lin 1 with equal limits")
        if self.scale == "lin":
            count = self.points
            if not single and (b - a) / (count - 1) < b * 1e-10:
                raise ModelError("Frequency interval too small")
        else:
            log = math.log10 if self.scale == "dec" else math.log2
            count = 1 + math.floor(self.points * log(b / a) + 1e-9)
        size = sum(1 + len(p.terminals) for p in circuit.components)
        size += len(circuit.wires) + len(circuit.junctions) + len(circuit.vias)
        if count > 4096 or 2 * count * size > 150_000:
            raise ModelError("Too many AC samples for this circuit")
        limits = " ".join(spice_number(float(x)) for x in (a, b))
        command = f".ac {self.scale} {self.points} {limits}"
        drive = "AC " + " ".join(spice_number(float(x)) for x in values[:2])
        return Spectrum(self, source.reference, count, command, drive)


@dataclass(frozen=True, slots=True)
class Spectrum:
    spec: AC
    reference: str
    count: int
    command: str
    drive: str

    @property
    def executed(self):
        # A shorter span than one decade step would divide by zero in ngspice 42.
        if self.spec.scale == "dec" and self.count == 1:
            start = spice_number(float(self.spec.start_hz))
            return f".ac lin 1 {start} {start}"
        # ngspice 47 returns only the start for lin 2. Retain both endpoints.
        return self.command.replace(".ac lin 2 ", ".ac lin 3 ")

    @property
    def raw_count(self):
        return 3 if self.spec.scale == "lin" and self.count == 2 else self.count

    def identity(self, revision: str):
        key = " ".join((revision, self.command, self.reference, self.drive))
        return hashlib.sha256(key.encode("ascii")).hexdigest()

    def apply(self, lines: str, expected: dict[str, str]) -> str:
        rows = []
        for row in lines.removesuffix(".end\n").splitlines():
            tokens = row.split()
            ref = tokens[0]
            if ref == self.reference:
                tokens.append(self.drive)
            if ref[0].upper() in "CIDQM":
                # Measure AC current entering the first pin. @device fields may
                # describe the DC bias instead of a complex terminal current.
                internal = "sense_" + ref
                rows.append(f"V.{ref} {tokens[1]} {internal} 0")
                tokens[1] = internal
            rows.append(" ".join(tokens))
        rows.extend(".save " + name for name in expected)
        return "\n".join(rows) + "\n"

    def check_frequencies(self, values: list[float]):
        s = self.spec
        if any(a >= b for a, b in zip(values, values[1:], strict=False)):
            raise SolverError("AC frequencies must increase.")

        def matches(frequency):
            return all(
                math.isclose(f, frequency(i), rel_tol=1e-11) for i, f in enumerate(values)
            )

        n = len(values) - 1
        if not n:
            ok = matches(lambda _: s.start_hz)
        elif s.scale == "lin":
            ok = matches(lambda i: s.start_hz + (s.stop_hz - s.start_hz) * i / n)
        else:
            base = 10 if s.scale == "dec" else 2
            ok = matches(lambda i: s.start_hz * base ** (i / s.points))
            # Some ngspice versions fit a partial final decade to the stop.
            if not ok and base == 10:
                ok = matches(lambda i: s.start_hz * (s.stop_hz / s.start_hz) ** (i / n))
        if not ok:
            raise SolverError("AC frequency grid does not match the request.")

    def check_drive(self, real, imag):
        source = self.spec.source_id
        key = "voltage_v" if self.reference[0].upper() == "V" else "current_a"
        actual = complex(real["devices"][source][key], imag["devices"][source][key])
        expected = cmath.rect(self.spec.magnitude, math.radians(self.spec.phase_deg))
        if not cmath.isclose(actual, expected, rel_tol=1e-9):
            raise SolverError("AC excitation differs from the requested magnitude or phase.")
