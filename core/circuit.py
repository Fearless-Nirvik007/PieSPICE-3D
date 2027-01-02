"""Immutable circuit records. Only explicit references describe connections."""

import hashlib
import json
import math
import unicodedata
from dataclasses import asdict, dataclass, field, fields
from typing import get_args, get_origin
from uuid import UUID, uuid4

SCHEMA_VERSION = 1
# Integer schematic coordinates must survive transfer to the TypeScript editor.
MAX_INTEGER = 2**53 - 1
SI_UNITS = frozenset({"1", "V", "A", "ohm", "S", "F", "H", "s", "Hz", "K", "m", "A/V²"})


class ModelError(ValueError):
    """A circuit violates the structural contract."""


def _name(value: str, field_name: str) -> str:
    if type(value) is not str or not value or value != value.strip() or not value.isprintable():
        raise ModelError(f"Invalid {field_name}: expected nonempty, trimmed printable text")
    return unicodedata.normalize("NFC", value).casefold()


def _integer(value: int, field_name: str) -> None:
    if type(value) is not int or abs(value) > MAX_INTEGER:
        raise ModelError(f"Invalid {field_name}: expected a safe integer")


def _identifier(value: str) -> None:
    if type(value) is str:
        try:
            parsed = UUID(value)
        except ValueError:
            pass
        else:
            if parsed.version == 4 and str(parsed) == value:
                return
    raise ModelError("Expected a canonical UUIDv4 identifier")


def _records(values: tuple, kind: type) -> None:
    if type(values) is not tuple or any(type(item) is not kind for item in values):
        raise ModelError(f"Expected a tuple of {kind.__name__} records")


def _unique(values, field_name: str) -> None:
    seen = set()
    for value in values:
        if value in seen:
            raise ModelError(f"Duplicate {field_name}: {value}")
        seen.add(value)


@dataclass(frozen=True, slots=True, kw_only=True)
class Entity:
    id: str = field(default_factory=lambda: str(uuid4()))

    def __post_init__(self):
        _identifier(self.id)


@dataclass(frozen=True, slots=True, kw_only=True)
class Layer(Entity):
    name: str
    z: int


@dataclass(frozen=True, slots=True, kw_only=True)
class Parameter:
    name: str
    value_si: float
    unit: str

    def __post_init__(self):
        _name(self.name, "parameter name")
        if type(self.unit) is not str or self.unit not in SI_UNITS:
            raise ModelError(f"Unsupported SI unit: {self.unit}")
        if type(self.value_si) is int:
            _integer(self.value_si, "SI value")
        elif type(self.value_si) is not float or not math.isfinite(self.value_si):
            raise ModelError("Expected a finite SI value")
        # Equivalent integer and floating-point inputs have the same revision.
        object.__setattr__(self, "value_si", float(self.value_si) or 0.0)


@dataclass(frozen=True, slots=True, kw_only=True)
class Terminal(Entity):
    name: str


@dataclass(frozen=True, slots=True, kw_only=True)
class Component(Entity):
    reference: str
    kind: str
    layer_id: str
    x: int
    y: int
    rotation_deg: int = 0
    terminals: tuple[Terminal, ...]
    parameters: tuple[Parameter, ...] = ()
    control_id: str | None = None

    def check_definition(self) -> None:
        if self.control_id is not None:
            _identifier(self.control_id)
            if self.kind not in ("builtin.cccs.v1", "builtin.ccvs.v1"):
                raise ModelError("Unexpected controlling source")
        _name(self.reference, "reference")
        _identifier(self.layer_id)
        _integer(self.x, "X")
        _integer(self.y, "Y")
        _name(self.kind, "component kind")
        _integer(self.rotation_deg, "rotation")
        if self.rotation_deg not in (0, 90, 180, 270):
            raise ModelError("Expected a quarter-turn rotation in degrees")
        _records(self.terminals, Terminal)
        _records(self.parameters, Parameter)
        if not self.terminals:
            raise ModelError("A component requires at least one terminal")
        _unique((_name(t.name, "terminal name") for t in self.terminals), "terminal name")
        _unique((_name(p.name, "parameter name") for p in self.parameters), "parameter name")
        if self.kind.casefold().startswith("builtin."):
            # Load the catalog only for built-ins. Research fixtures can use other kinds.
            from .library import definition

            definition(self.kind).check(self)


@dataclass(frozen=True, slots=True, kw_only=True)
class Junction(Entity):
    layer_id: str
    x: int
    y: int


@dataclass(frozen=True, slots=True, kw_only=True)
class Wire(Entity):
    start_id: str
    end_id: str


@dataclass(frozen=True, slots=True, kw_only=True)
class Via(Entity):
    """Only the listed junctions are contacts, even when other planes lie between."""

    junction_ids: tuple[str, ...]


@dataclass(frozen=True, slots=True, kw_only=True)
class Net(Entity):
    """A name anchored to one endpoint. Membership is derived by connectivity.extract_nodes."""

    name: str
    anchor_id: str


@dataclass(frozen=True, slots=True, kw_only=True)
class Circuit(Entity):
    layers: tuple[Layer, ...]
    components: tuple[Component, ...] = ()
    junctions: tuple[Junction, ...] = ()
    wires: tuple[Wire, ...] = ()
    vias: tuple[Via, ...] = ()
    nets: tuple[Net, ...] = ()
    schema_version: int = SCHEMA_VERSION

    def __post_init__(self):
        Entity.__post_init__(self)
        if type(self.schema_version) is not int or self.schema_version != SCHEMA_VERSION:
            raise ModelError("Unsupported circuit schema version")
        collections = (
            (self.layers, Layer),
            (self.components, Component),
            (self.junctions, Junction),
            (self.wires, Wire),
            (self.vias, Via),
            (self.nets, Net),
        )
        for entries, kind in collections:
            _records(entries, kind)
        if not self.layers:
            raise ModelError("A circuit requires at least one layer")

        ids = {self.id}

        def register(item: Entity):
            if item.id in ids:
                raise ModelError(f"Duplicate identifier: {item.id}")
            ids.add(item.id)

        for entries, _ in collections:
            for item in entries:
                register(item)

        for layer in self.layers:
            _integer(layer.z, "layer height")
        _unique((layer.z for layer in self.layers), "layer height")
        _unique((_name(layer.name, "layer name") for layer in self.layers), "layer name")
        layer_ids = {layer.id for layer in self.layers}
        endpoints: dict[str, str] = {}

        def require_layer(layer_id: str):
            if layer_id not in layer_ids:
                raise ModelError(f"Unknown layer: {layer_id}")

        sources = {p.id for p in self.components if p.kind == "builtin.dc_voltage.v1"}
        for part in self.components:
            part.check_definition()
            if part.control_id is not None and part.control_id not in sources:
                raise ModelError("Expected an independent voltage source as control")
            require_layer(part.layer_id)
            for terminal in part.terminals:
                register(terminal)
                endpoints[terminal.id] = part.layer_id
        _unique((_name(p.reference, "reference") for p in self.components), "reference")

        for junction in self.junctions:
            _identifier(junction.layer_id)
            require_layer(junction.layer_id)
            _integer(junction.x, "X")
            _integer(junction.y, "Y")
            endpoints[junction.id] = junction.layer_id
        self._check_connections(endpoints)

    def _check_connections(self, endpoints: dict[str, str]) -> None:
        def endpoint_layer(identifier: str) -> str:
            _identifier(identifier)
            if identifier not in endpoints:
                raise ModelError(f"Unknown terminal or junction: {identifier}")
            return endpoints[identifier]

        for wire in self.wires:
            if endpoint_layer(wire.start_id) != endpoint_layer(wire.end_id):
                raise ModelError("A wire must stay on one layer")
            if wire.start_id == wire.end_id:
                raise ModelError("A wire requires two distinct endpoints")

        contacts = {j.id: j for j in self.junctions}
        for via in self.vias:
            _records(via.junction_ids, str)
            if len(via.junction_ids) < 2:
                raise ModelError("A via requires at least two contacts")
            if any(key not in contacts for key in via.junction_ids):
                raise ModelError("Unknown via junction")
            landings = [contacts[key] for key in via.junction_ids]
            _unique((j.layer_id for j in landings), "via contact layer")
            if len({(j.x, j.y) for j in landings}) != 1:
                raise ModelError("Via contacts must have matching XY coordinates")

        for net in self.nets:
            endpoint_layer(net.anchor_id)
        _unique((net.anchor_id for net in self.nets), "net anchor")
        _unique((_name(net.name, "net name") for net in self.nets), "net name")

    def _data(self) -> dict:
        # Omit absent links to preserve earlier schema 1 records and revisions.
        data = asdict(self)
        for part in data["components"]:
            if part["control_id"] is None:
                del part["control_id"]
        return data

    def to_json(self) -> str:
        """Exchange only the model, preserving record order and all identifiers."""
        return _encode(self._data())

    @classmethod
    def from_json(cls, text: str) -> "Circuit":
        """Require every field on input so missing IDs never receive defaults."""
        return cls.from_record(load_json(text))

    @classmethod
    def from_record(cls, data: object) -> "Circuit":
        return _decode_record(cls, data)

    @property
    def revision(self) -> str:
        """Ignore collection order but preserve terminal order and all record values."""
        data = self._data()
        for name in ("layers", "components", "junctions", "wires", "vias", "nets"):
            data[name] = sorted(data[name], key=lambda item: item["id"])
        for part in data["components"]:
            part["parameters"] = sorted(part["parameters"], key=lambda p: p["name"])
        for via in data["vias"]:
            via["junction_ids"] = sorted(via["junction_ids"])
        return hashlib.sha256(_encode(data).encode("utf-8")).hexdigest()


def _encode(data: dict) -> str:
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _parse_float(text: str) -> float:
    value = float(text)
    # A nonzero significand can round to zero before Parameter sees the input.
    if not math.isfinite(value) or (
        value == 0 and any(c in "123456789" for c in text.lower().partition("e")[0])
    ):
        raise ModelError("Number outside the finite floating-point range")
    return value


def load_json(text: str):
    """Decode structured solver input with the same numeric and duplicate-key rules."""
    if type(text) is not str:
        raise ModelError("Expected circuit JSON text")
    try:
        data = json.loads(
            text,
            object_pairs_hook=_distinct_fields,
            parse_float=_parse_float,
            parse_constant=_parse_float,
        )
    except ModelError:
        raise
    except (ValueError, RecursionError) as exc:
        raise ModelError("Invalid circuit JSON") from exc
    return data


def _distinct_fields(pairs: list[tuple[str, object]]) -> dict:
    _unique((key for key, _ in pairs), "JSON field")
    return dict(pairs)


def _decode_record(kind: type, data: object):
    # Only follow tuple element types from our dataclasses. The payload cannot
    # select a class. The constructors check scalar types and all references.
    schema = fields(kind)
    if kind is Component and type(data) is dict:
        if "control_id" in data:
            _identifier(data["control_id"])
        else:
            data["control_id"] = None
    if type(data) is not dict or data.keys() != {f.name for f in schema}:
        raise ModelError(f"Missing or unexpected fields in {kind.__name__}")
    for f in schema:
        if get_origin(f.type) is tuple:
            items = data[f.name]
            if type(items) is not list:
                raise ModelError(f"Expected an array for {f.name}")
            element = get_args(f.type)[0]
            data[f.name] = tuple(
                item if element is str else _decode_record(element, item) for item in items
            )
    return kind(**data)
