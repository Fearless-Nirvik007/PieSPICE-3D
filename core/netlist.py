"""Generate a circuit-only ngspice deck from explicit connections. No execution."""

import re
from dataclasses import dataclass
from decimal import Decimal

from .circuit import Circuit, ModelError
from .connectivity import extract_nodes
from .diagnostics import Diagnostic, check_circuit
from .library import definition


@dataclass(frozen=True, slots=True)
class Netlist:
    text: str
    revision: str
    warnings: tuple[Diagnostic, ...]
    nodes: tuple[str, ...]
    node_by_id: tuple[tuple[str, str], ...]


def spice_number(value: float) -> str:
    # Match the editor's shortest decimal form, including its exponent thresholds.
    if value == 0:
        return "0"
    literal = repr(value)
    if 1e-6 <= abs(value) < 1e21:
        return format(Decimal(literal), "f").removesuffix(".0")
    mantissa, exponent = literal.split("e")
    return f"{mantissa}e{int(exponent):+d}"


def generate_netlist(circuit: Circuit) -> Netlist:
    """Require the supported library and DC checks. Keep advisories with the deck."""
    findings = check_circuit(circuit)
    errors = [item.code for item in findings if item.severity == "error"]
    if errors:
        raise ModelError("Netlist blocked by wiring errors: " + ", ".join(errors))

    groups = extract_nodes(circuit)
    owner = {pin: node for node in groups for pin in node.endpoint_ids}
    names: dict[str, str] = {}

    def node_name(pin: str) -> str:
        node = owner[pin]
        if node.is_ground:
            return "0"
        return names.setdefault(node.endpoint_ids[0], f"N{len(names) + 1}")

    lines = ["* PieSPICE 3D"]
    models = []
    devices = {part.id: part for part in circuit.components}
    for part in sorted(circuit.components, key=lambda p: p.reference.upper()):
        if part.kind == "builtin.ground.v1":
            continue
        prefix = definition(part.kind).prefix
        if prefix not in {"R", "C", "L", "V", "I", "E", "G", "F", "H", "D", "Q", "M"}:
            raise ModelError("Unsupported netlist device")
        # Model references can be arbitrary printable text. Only emit editor-safe tokens.
        if not re.fullmatch(prefix + r"[a-z0-9_]{1,23}", part.reference, re.ASCII | re.I):
            raise ModelError(f"Expected a valid {prefix} device reference")
        tokens = [part.reference, *(node_name(t.id) for t in part.terminals)]
        if prefix in {"V", "I"}:
            tokens.append("DC")
        elif prefix in {"F", "H"}:
            if part.control_id is None:
                raise ModelError("Missing controlling voltage source")
            tokens.append(devices[part.control_id].reference)
        if prefix in {"D", "Q", "M"}:
            # The model vocabulary comes exclusively from the checked catalog.
            spec = definition(part.kind)
            model = "PS_" + part.reference
            tokens.append(model)
            family = "D" if prefix == "D" else spec.symbol.upper()
            fields = ["LEVEL=1"] if prefix == "M" else []
            values = {p.name: spice_number(p.value_si) for p in part.parameters}
            for parameter in spec.parameters:
                target = tokens if parameter.name in {"w", "l"} else fields
                target.append(parameter.name.upper() + "=" + values[parameter.name])
            models.append(f".model {model} {family} ({' '.join(fields)})")
        else:
            tokens.append(spice_number(part.parameters[0].value_si))
        lines.append(" ".join(tokens))
    lines.extend(models)
    lines.append(".end")

    # Use the exact names assigned above. An unused conductor has no solver voltage.
    by_id = {}
    for group in groups:
        name = "0" if group.is_ground else names.get(group.endpoint_ids[0])
        if name is not None:
            for uid in (*group.endpoint_ids, *group.wire_ids, *group.via_ids):
                by_id[uid] = name
    for net in circuit.nets:
        if net.anchor_id in by_id:
            by_id[net.id] = by_id[net.anchor_id]
    for part in circuit.components:
        if part.kind == "builtin.ground.v1":
            by_id[part.id] = "0"
    return Netlist(
        "\n".join(lines) + "\n",
        circuit.revision,
        findings,
        tuple(names.values()),
        tuple(sorted(by_id.items())),
    )
