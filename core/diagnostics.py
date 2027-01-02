"""Read-only DC topology checks for the built-in component library."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Literal

from .circuit import Circuit
from .connectivity import extract_nodes
from .library import validate_library


@dataclass(frozen=True, slots=True)
class Diagnostic:
    severity: Literal["error", "warning"]
    code: str
    endpoint_ids: tuple[str, ...] = ()


def check_circuit(circuit: Circuit) -> tuple[Diagnostic, ...]:
    """Check committed connections only. Reject models outside the catalog."""
    validate_library(circuit)
    nodes = extract_nodes(circuit)
    owner = {pin: i for i, node in enumerate(nodes) for pin in node.endpoint_ids}
    reference = next((i for i, node in enumerate(nodes) if node.is_ground), None)
    issues: list[Diagnostic] = []
    neighbors: dict[int, set[int]] = defaultdict(set)
    pins: dict[int, list[str]] = defaultdict(list)
    # Ideal sources and inductors constrain DC voltages. Track their forest
    # separately so a loop containing a resistor never triggers this rule.
    parents = list(range(len(nodes)))

    def root(i: int) -> int:
        while i != parents[i]:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    for part in sorted(circuit.components, key=lambda part: part.id):
        if part.kind == "builtin.ground.v1":
            continue
        ends = tuple(sorted(t.id for t in part.terminals))
        a, b = (owner[t] for t in ends)
        for pin in ends:
            pins[owner[pin]].append(pin)
        if part.kind == "builtin.capacitor.v1":
            if a == b:
                issues.append(Diagnostic("warning", "bypassed_capacitor", ends))
            continue  # Neither plate provides a DC path to the other.
        neighbors[a].add(b)
        neighbors[b].add(a)
        if part.kind == "builtin.resistor.v1":
            if a == b:
                issues.append(Diagnostic("warning", "bypassed_resistor", ends))
        elif part.kind in ("builtin.dc_voltage.v1", "builtin.inductor.v1"):
            if a == b and part.kind == "builtin.inductor.v1":
                issues.append(Diagnostic("error", "shorted_inductor", ends))
            elif a == b:
                code = "shorted_source" if part.parameters[0].value_si else "redundant_source"
                issues.append(Diagnostic("error", code, ends))
            elif root(a) == root(b):
                issues.append(Diagnostic("error", "source_loop", ends))
            else:
                parents[root(a)] = root(b)

    if not pins:
        issues.append(Diagnostic("error", "no_devices"))
    elif reference is None:
        issues.append(Diagnostic("error", "missing_ground"))
    else:
        visited: set[int] = set()
        for node_id in pins:
            if node_id in visited:
                continue
            group = {node_id}
            todo = [node_id]
            while todo:
                for peer in neighbors[todo.pop()] - group:
                    group.add(peer)
                    todo.append(peer)
            visited.update(group)
            if reference not in group:
                targets = tuple(sorted(pin for i in group for pin in pins[i]))
                issues.append(Diagnostic("error", "floating_island", targets))

    for i, node in enumerate(nodes):
        if node.is_ground:
            continue
        if i not in pins:
            issues.append(Diagnostic("warning", "unused_net", node.endpoint_ids))
        elif len(pins[i]) == 1:
            issues.append(Diagnostic("warning", "open_pin", tuple(pins[i])))

    degree = Counter(pin for wire in circuit.wires for pin in (wire.start_id, wire.end_id))
    contacts = {j for via in circuit.vias for j in via.junction_ids}
    for pad in circuit.junctions:
        if owner[pad.id] not in pins and owner[pad.id] != reference:
            continue  # Already covered by a single unused-net warning.
        if pad.id in contacts:
            if not degree[pad.id]:
                issues.append(Diagnostic("warning", "unused_contact", (pad.id,)))
        elif degree[pad.id] < 2:
            issues.append(Diagnostic("warning", "dangling_junction", (pad.id,)))

    return tuple(sorted(issues, key=lambda d: (d.severity, d.code, d.endpoint_ids)))
