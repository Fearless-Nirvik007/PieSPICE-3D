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
    # A possible feedback path must support both current balance and voltage
    # dependence. Neither graph alone proves a unique operating point.
    balance: dict[int, set[int]] = defaultdict(set)
    voltage: dict[int, set[int]] = defaultdict(set)
    sensed = {
        p.control_id for p in circuit.components if p.control_id and p.parameters[0].value_si
    }
    fixed = list(range(len(nodes)))
    unsensed = fixed.copy()

    def closes(parents, a, b):
        def root(i):
            while i != parents[i]:
                parents[i] = parents[parents[i]]
                i = parents[i]
            return i

        left, right = root(a), root(b)
        parents[left] = right
        return left == right

    for part in sorted(circuit.components, key=lambda part: part.id):
        if part.kind == "builtin.ground.v1":
            continue
        outputs = part.terminals[:2]
        ends = tuple(sorted(t.id for t in outputs))
        a, b = (owner[t] for t in ends)
        for pin in part.terminals:
            pins[owner[pin.id]].append(pin.id)
        if part.kind in ("builtin.cccs.v1", "builtin.ccvs.v1") and not part.control_id:
            issues.append(Diagnostic("error", "missing_control", ends))
        if part.kind in {
            "builtin.diode.v1",
            "builtin.npn.v1",
            "builtin.pnp.v1",
            "builtin.nmos.v1",
            "builtin.pmos.v1",
        }:
            # Junctions are possible DC paths. Never use an insulated gate
            # to supply DC current. Its voltage can affect the channel.
            first = owner[part.terminals[0].id]
            is_mos = part.kind in {"builtin.nmos.v1", "builtin.pmos.v1"}
            for index, pin in enumerate(part.terminals[1:], 1):
                peer = owner[pin.id]
                edges = voltage if is_mos and index == 1 else neighbors
                edges[first].add(peer)
                edges[peer].add(first)
            if part.kind == "builtin.diode.v1" and a == b:
                issues.append(Diagnostic("warning", "bypassed_diode", ends))
            continue
        gain = part.parameters[0].value_si
        if part.kind in ("builtin.vcvs.v1", "builtin.vccs.v1") and gain:
            c, d = (owner[t.id] for t in part.terminals[2:])
            voltage[c].add(d)
            voltage[d].add(c)
        if part.kind in ("builtin.dc_current.v1", "builtin.cccs.v1", "builtin.vccs.v1"):
            if a == b:
                issues.append(Diagnostic("warning", "bypassed_current", ends))
            if part.kind != "builtin.dc_current.v1" and gain:
                balance[a].add(b)
                balance[b].add(a)
            continue
        if part.kind == "builtin.capacitor.v1":
            if a == b:
                issues.append(Diagnostic("warning", "bypassed_capacitor", ends))
            continue  # Neither plate provides a DC path to the other.
        neighbors[a].add(b)
        neighbors[b].add(a)
        if part.kind == "builtin.resistor.v1":
            if a == b:
                issues.append(Diagnostic("warning", "bypassed_resistor", ends))
        elif part.kind in (
            "builtin.dc_voltage.v1",
            "builtin.inductor.v1",
            "builtin.vcvs.v1",
            "builtin.ccvs.v1",
        ):
            if a == b and part.kind in ("builtin.vcvs.v1", "builtin.ccvs.v1"):
                issues.append(Diagnostic("error", "shorted_controlled_voltage", ends))
            elif a == b and part.kind == "builtin.inductor.v1":
                issues.append(Diagnostic("error", "shorted_inductor", ends))
            elif a == b:
                code = "shorted_source" if part.parameters[0].value_si else "redundant_source"
                issues.append(Diagnostic("error", code, ends))
            else:
                # Fixed voltage equations cannot form a cycle. Unsensed
                # branch currents cannot circulate freely either.
                constant = (
                    part.kind in ("builtin.dc_voltage.v1", "builtin.inductor.v1") or not gain
                )
                fixed_loop = constant and closes(fixed, a, b)
                free_loop = part.id not in sensed and closes(unsensed, a, b)
                if fixed_loop or free_loop:
                    issues.append(Diagnostic("error", "source_loop", ends))

    def reachable(extra):
        reached = {reference}
        todo = [reference]
        while todo:
            i = todo.pop()
            for peer in (neighbors[i] | extra.get(i, set())) - reached:
                reached.add(peer)
                todo.append(peer)
        return reached

    if not pins:
        issues.append(Diagnostic("error", "no_devices"))
    elif reference is None:
        issues.append(Diagnostic("error", "missing_ground"))
    else:
        visited = reachable(balance) & reachable(voltage)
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
