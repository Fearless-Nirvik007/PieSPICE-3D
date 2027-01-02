"""Read-only built-in definitions shared with the offline editor."""

import json
import re
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType

from .circuit import (
    SI_UNITS,
    Circuit,
    Component,
    ModelError,
    Parameter,
    Terminal,
    _distinct_fields,
    _name,
    _unique,
)


@dataclass(frozen=True, slots=True)
class ParameterSpec:
    name: str
    label: str
    unit: str
    domain: str

    def __post_init__(self):
        _name(self.name, "parameter key")
        _name(self.label, "parameter label")
        if type(self.unit) is not str or self.unit not in SI_UNITS:
            raise ModelError(f"Unknown unit for {self.name}")
        if self.domain not in ("positive", "finite"):
            raise ModelError(f"Unknown domain for {self.name}")


@dataclass(frozen=True, slots=True)
class Definition:
    kind: str
    name: str
    category: str
    prefix: str
    symbol: str
    terminals: tuple[str, ...]
    parameters: tuple[ParameterSpec, ...]
    equation: str
    description: str

    def __post_init__(self):
        for text in (
            self.kind,
            self.name,
            self.category,
            self.prefix,
            self.symbol,
            self.equation,
            self.description,
        ):
            _name(text, "catalog text")
        if not re.fullmatch(r"builtin\.[a-z][a-z0-9_]*\.v[1-9][0-9]*", self.kind):
            raise ModelError(f"Invalid versioned kind: {self.kind}")
        if not self.terminals:
            raise ModelError(f"Missing terminals for {self.kind}")
        _unique((_name(t, "terminal") for t in self.terminals), "terminal")
        _unique((p.name.casefold() for p in self.parameters), "parameter")

    def check(self, part: Component) -> None:
        """Check a structurally valid component against the exact pin and input contract."""
        if part.kind != self.kind:
            raise ModelError(f"{part.reference} does not match {self.kind}")
        if tuple(t.name for t in part.terminals) != self.terminals:
            raise ModelError(f"{part.reference} requires ordered terminals {self.terminals}")
        actual = {p.name: p for p in part.parameters}
        if actual.keys() != {p.name for p in self.parameters}:
            raise ModelError(f"Missing or unexpected parameters on {part.reference}")
        for spec in self.parameters:
            value = actual[spec.name]
            if value.unit != spec.unit:
                raise ModelError(f"{part.reference} requires {spec.name} in {spec.unit}")
            if spec.domain == "positive" and value.value_si <= 0:
                raise ModelError(f"{part.reference} requires positive {spec.name}")

    def create(
        self,
        *,
        reference: str,
        layer_id: str,
        x: int,
        y: int,
        rotation_deg: int = 0,
        control_id: str | None = None,
        values_si: Mapping[str, float] | None = None,
    ) -> Component:
        """Create a new instance with unique terminal IDs and explicit SI values."""
        values = {} if values_si is None else values_si
        if not isinstance(values, Mapping) or values.keys() != {
            s.name for s in self.parameters
        }:
            raise ModelError(f"Missing or unexpected parameters on {reference}")
        part = Component(
            reference=reference,
            control_id=control_id,
            kind=self.kind,
            layer_id=layer_id,
            x=x,
            y=y,
            rotation_deg=rotation_deg,
            terminals=tuple(Terminal(name=t) for t in self.terminals),
            parameters=tuple(
                Parameter(name=s.name, value_si=values[s.name], unit=s.unit)
                for s in self.parameters
            ),
        )
        part.check_definition()
        return part


def _read_catalog(text: str) -> Mapping[str, Definition]:
    catalog = json.loads(text, object_pairs_hook=_distinct_fields)
    if (
        type(catalog) is not dict
        or catalog.keys() != {"schema_version", "components"}
        or type(catalog["schema_version"]) is not int
        or catalog["schema_version"] != 1
        or type(catalog["components"]) is not list
        or not catalog["components"]
    ):
        raise ModelError("Invalid or unsupported component catalog")
    entries = {}
    for record in catalog["components"]:
        try:
            pins = record.pop("terminals")
            inputs = record.pop("parameters")
            if type(pins) is not list or type(inputs) is not list:
                raise ModelError("Expected arrays of terminals and parameters")
            entry = Definition(
                **record,
                terminals=tuple(pins),
                parameters=tuple(ParameterSpec(**spec) for spec in inputs),
            )
        except (AttributeError, KeyError, TypeError) as exc:
            raise ModelError("Malformed component definition") from exc
        if entry.kind in entries:
            raise ModelError(f"Duplicate component kind: {entry.kind}")
        entries[entry.kind] = entry
    return MappingProxyType(entries)


_SOURCE = Path(__file__).resolve().parents[1] / "models" / "components.json"
BUILTINS = _read_catalog(_SOURCE.read_text(encoding="utf-8"))


def definition(kind: str) -> Definition:
    if type(kind) is not str or kind not in BUILTINS:
        raise ModelError(f"Unknown component kind: {kind}")
    return BUILTINS[kind]


def validate_library(circuit: Circuit) -> None:
    """Require every component, including custom kinds, to resolve in the built-in catalog."""
    for part in circuit.components:
        definition(part.kind).check(part)
