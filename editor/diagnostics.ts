import { definitions, semiconductorKind } from "./components";
import { extractNodes } from "./connectivity";
import type { WorkspaceObjects } from "./objects";

type Snapshot = ReturnType<WorkspaceObjects["snapshot"]>;
export type Diagnostic = {
  severity: "error" | "warning";
  code: "bypassed_diode" | "missing_control" | "bypassed_current" | "shorted_controlled_voltage" | "no_devices" | "missing_ground" | "floating_island" | "shorted_source" |
    "shorted_inductor" | "bypassed_capacitor" | "redundant_source" | "source_loop" | "bypassed_resistor" | "open_pin" |
    "unused_net" | "unused_contact" | "dangling_junction";
  endpoint_ids: string[];
};

function groups(size: number) {
  const parent = Array.from({ length: size }, (_, i) => i);
  function root(i: number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  function join(a: number, b: number) {
    const x = root(a), y = root(b);
    parent[x] = y;
    return x !== y;
  }
  return { root, join };
}

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

// Use one snapshot for both the net inspector and the report. Reachability
// through a device never merges endpoints in the ideal conductor graph.
export function checkCircuit(snapshot: Snapshot, nodes = extractNodes(snapshot)): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const owner = new Map<string, number>();
  const pins = nodes.map((): string[] => []);
  nodes.forEach((node, i) => {
    for (const id of node.endpoint_ids) owner.set(id, i);
  });
  const reference = nodes.findIndex(node => node.is_ground);
  const dc = groups(nodes.length);
  const balance = groups(nodes.length), voltage = groups(nodes.length);
  const fixed = groups(nodes.length), unsensed = groups(nodes.length);
  const sensed = new Set(snapshot.components.flatMap(p =>
    p.control_id && p.parameters[0].value_si ? [p.control_id] : []));
  for (const part of [...snapshot.components].sort((a, b) => compare(a.id, b.id))) {
    if (part.kind === definitions.ground.kind) continue;
    const ends = part.terminals.slice(0, 2).map(pin => pin.id).sort();
    const [a, b] = ends.map(id => owner.get(id)!);
    for (const { id } of part.terminals) pins[owner.get(id)!].push(id);
    const { kind } = part;
    if ((kind === definitions.cccs.kind || kind === definitions.ccvs.kind) && !part.control_id) {
      issues.push({ severity: "error", code: "missing_control", endpoint_ids: ends });
    }
    const semiconductor = semiconductorKind(kind);
    if (semiconductor) {
      const mos = semiconductor === "nmos" || semiconductor === "pmos";
      const first = owner.get(part.terminals[0].id)!;
      part.terminals.forEach((pin, index) => {
        const peer = owner.get(pin.id)!;
        voltage.join(first, peer);
        if (mos && index === 1) return;
        dc.join(first, peer);
        balance.join(first, peer);
      });
      if (semiconductor === "diode" && a === b) {
        issues.push({ severity: "warning", code: "bypassed_diode", endpoint_ids: ends });
      }
      continue;
    }
    const gain = part.parameters[0].value_si;
    if (gain && (kind === definitions.vccs.kind || kind === definitions.vcvs.kind)) {
      const [c, d] = part.terminals.slice(2).map(pin => owner.get(pin.id)!);
      voltage.join(c, d);
    }
    if (kind === definitions.current.kind || kind === definitions.cccs.kind || kind === definitions.vccs.kind) {
      if (a === b) issues.push({ severity: "warning", code: "bypassed_current", endpoint_ids: ends });
      if (kind !== definitions.current.kind && gain) balance.join(a, b);
      continue;
    }
    if (part.kind === definitions.capacitor.kind) {
      if (a === b) issues.push({ severity: "warning", code: "bypassed_capacitor", endpoint_ids: ends });
      continue;
    }
    dc.join(a, b);
    balance.join(a, b);
    voltage.join(a, b);
    if (part.kind === definitions.resistor.kind) {
      if (a === b) issues.push({ severity: "warning", code: "bypassed_resistor", endpoint_ids: ends });
    } else if (kind === definitions.source.kind || kind === definitions.inductor.kind ||
        kind === definitions.vcvs.kind || kind === definitions.ccvs.kind) {
      if (a === b && (kind === definitions.vcvs.kind || kind === definitions.ccvs.kind)) {
        issues.push({ severity: "error", code: "shorted_controlled_voltage", endpoint_ids: ends });
      } else if (a === b && part.kind === definitions.inductor.kind) {
        issues.push({ severity: "error", code: "shorted_inductor", endpoint_ids: ends });
      } else if (a === b) {
        const code = part.parameters[0].value_si === 0 ? "redundant_source" : "shorted_source";
        issues.push({ severity: "error", code, endpoint_ids: ends });
      } else {
        const constant = kind === definitions.source.kind || kind === definitions.inductor.kind || gain === 0;
        const fixedLoop = constant && !fixed.join(a, b);
        const freeLoop = !sensed.has(part.id) && !unsensed.join(a, b);
        if (fixedLoop || freeLoop) issues.push({ severity: "error", code: "source_loop", endpoint_ids: ends });
      }
    } else throw new Error("Unsupported device kind");
  }

  const islands = new Map<number, string[]>();
  nodes.forEach((node, i) => {
    if (pins[i].length) {
      const key = dc.root(i);
      if (!islands.has(key)) islands.set(key, []);
      for (const id of pins[i]) islands.get(key)!.push(id);
    }
    if (node.is_ground) return;
    if (!pins[i].length) issues.push({ severity: "warning", code: "unused_net", endpoint_ids: node.endpoint_ids });
    else if (pins[i].length === 1) issues.push({ severity: "warning", code: "open_pin", endpoint_ids: pins[i] });
  });
  if (!islands.size) issues.push({ severity: "error", code: "no_devices", endpoint_ids: [] });
  else if (reference < 0) issues.push({ severity: "error", code: "missing_ground", endpoint_ids: [] });
  else for (const [key, ids] of islands) {
    // Controlled sources can close feedback paths without joining physical nets.
    if (balance.root(key) !== balance.root(reference) || voltage.root(key) !== voltage.root(reference)) {
      issues.push({ severity: "error", code: "floating_island", endpoint_ids: ids.sort() });
    }
  }

  const degree = new Map<string, number>();
  for (const wire of snapshot.wires) {
    for (const id of [wire.start_id, wire.end_id]) degree.set(id, (degree.get(id) ?? 0) + 1);
  }
  const contacts = new Set(snapshot.vias.flatMap(via => via.junction_ids));
  for (const { id } of snapshot.junctions) {
    const i = owner.get(id)!;
    if (!pins[i].length && i !== reference) continue;
    const count = degree.get(id) ?? 0;
    if (contacts.has(id)) {
      if (!count) issues.push({ severity: "warning", code: "unused_contact", endpoint_ids: [id] });
    } else if (count < 2) {
      issues.push({ severity: "warning", code: "dangling_junction", endpoint_ids: [id] });
    }
  }
  return issues.sort((a, b) => compare(a.severity, b.severity) || compare(a.code, b.code) ||
    compare(a.endpoint_ids.join(), b.endpoint_ids.join()));
}
