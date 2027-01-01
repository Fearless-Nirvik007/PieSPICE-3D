"""Derive ideal conductor groups from a validated snapshot, without changing it."""

from dataclasses import dataclass

from .circuit import Circuit


@dataclass(frozen=True, slots=True)
class ElectricalNode:
    endpoint_ids: tuple[str, ...]
    wire_ids: tuple[str, ...]
    via_ids: tuple[str, ...]
    branch_ids: tuple[str, ...]
    is_ground: bool
    names: tuple[str, ...]


def extract_nodes(circuit: Circuit) -> tuple[ElectricalNode, ...]:
    """Include isolated endpoints. Names annotate a group but never create edges."""
    neighbors: dict[str, list[str]] = {j.id: [] for j in circuit.junctions}
    arms = dict.fromkeys(neighbors, 0)
    grounds: list[str] = []
    for part in circuit.components:
        for pin in part.terminals:
            neighbors[pin.id] = []
            arms[pin.id] = 1  # A device terminal contributes one local branch.
            if part.kind == "builtin.ground.v1":
                grounds.append(pin.id)

    def link(a: str, b: str) -> None:
        neighbors[a].append(b)
        neighbors[b].append(a)
        arms[a] += 1
        arms[b] += 1

    for wire in circuit.wires:
        link(wire.start_id, wire.end_id)
    heights = {layer.id: layer.z for layer in circuit.layers}
    levels = {j.id: heights[j.layer_id] for j in circuit.junctions}
    for via in circuit.vias:
        contacts = sorted(via.junction_ids, key=levels.__getitem__)
        for a, b in zip(contacts, contacts[1:], strict=False):
            link(a, b)
    # Ground symbols share a reference without adding physical wire branches.
    for other in grounds[1:]:
        neighbors[grounds[0]].append(other)
        neighbors[other].append(grounds[0])

    owner: dict[str, str] = {}
    groups: dict[str, list[str]] = {}
    for root in sorted(neighbors):
        if root in owner:
            continue
        todo = [root]
        owner[root] = root
        groups[root] = []
        while todo:
            endpoint = todo.pop()
            groups[root].append(endpoint)
            for peer in neighbors[endpoint]:
                if peer not in owner:
                    owner[peer] = root
                    todo.append(peer)

    wires: dict[str, list[str]] = {key: [] for key in groups}
    vias: dict[str, list[str]] = {key: [] for key in groups}
    names: dict[str, list[str]] = {key: [] for key in groups}
    for wire in circuit.wires:
        wires[owner[wire.start_id]].append(wire.id)
    for via in circuit.vias:
        vias[owner[via.junction_ids[0]]].append(via.id)
    for net in circuit.nets:
        names[owner[net.anchor_id]].append(net.name)
    ground = owner[grounds[0]] if grounds else None
    return tuple(
        ElectricalNode(
            endpoint_ids=tuple(sorted(members)),
            wire_ids=tuple(sorted(wires[key])),
            via_ids=tuple(sorted(vias[key])),
            branch_ids=tuple(sorted(e for e in members if arms[e] >= 3)),
            is_ground=key == ground,
            names=tuple(sorted(names[key])),
        )
        for key, members in groups.items()
    )
