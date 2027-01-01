import { definitions } from "./components";
import type { WorkspaceObjects } from "./objects";

type Snapshot = ReturnType<WorkspaceObjects["snapshot"]>;
export type ConnectionContext = {
  snapshot: Snapshot;
  nodes: ElectricalNode[];
  labels: ReturnType<WorkspaceObjects["endpointLabels"]>;
};
type Topology = Omit<Snapshot, "nets"> & { nets: { anchor_id: string; name: string }[] };

export type ElectricalNode = {
  endpoint_ids: string[];
  wire_ids: string[];
  via_ids: string[];
  branch_ids: string[];
  is_ground: boolean;
  names: string[];
};

// Work only on committed, structurally valid records. No camera, bend or XY data is needed.
export function extractNodes(snapshot: Topology): ElectricalNode[] {
  const parent = new Map<string, string>();
  const arms = new Map<string, number>();
  const heights = new Map(snapshot.layers.map(layer => [layer.id, layer.z]));
  const levels = new Map<string, number>();
  function root(id: string) {
    if (!parent.has(id)) throw new Error("Unknown connection endpoint");
    while (id !== parent.get(id)) {
      const next = parent.get(parent.get(id)!)!;
      parent.set(id, next);
      id = next;
    }
    return id;
  }
  function join(a: string, b: string, physical = true) {
    parent.set(root(a), root(b));
    if (physical) {
      arms.set(a, arms.get(a)! + 1);
      arms.set(b, arms.get(b)! + 1);
    }
  }

  let ground: string | undefined;
  for (const part of snapshot.components) {
    for (const pin of part.terminals) {
      parent.set(pin.id, pin.id);
      arms.set(pin.id, 1);
      if (part.kind === definitions.ground.kind) {
        if (ground) join(ground, pin.id, false);
        ground = pin.id;
      }
    }
  }
  for (const pad of snapshot.junctions) {
    parent.set(pad.id, pad.id);
    arms.set(pad.id, 0);
    levels.set(pad.id, heights.get(pad.layer_id)!);
  }
  for (const wire of snapshot.wires) join(wire.start_id, wire.end_id);
  for (const via of snapshot.vias) {
    const ids = [...via.junction_ids].sort((a, b) => levels.get(a)! - levels.get(b)!);
    for (let i = 1; i < ids.length; i++) join(ids[i - 1], ids[i]);
  }

  // Canonicalize by endpoint UUID so storage order and union direction are irrelevant.
  const groups = new Map<string, ElectricalNode>();
  for (const id of [...parent.keys()].sort()) {
    const key = root(id);
    if (!groups.has(key)) groups.set(key, {
      endpoint_ids: [], wire_ids: [], via_ids: [], branch_ids: [], names: [], is_ground: false,
    });
    const node = groups.get(key)!;
    node.endpoint_ids.push(id);
    if (arms.get(id)! >= 3) node.branch_ids.push(id);
    if (id === ground) node.is_ground = true;
  }
  for (const w of snapshot.wires) groups.get(root(w.start_id))!.wire_ids.push(w.id);
  for (const v of snapshot.vias) groups.get(root(v.junction_ids[0]))!.via_ids.push(v.id);
  for (const n of snapshot.nets) groups.get(root(n.anchor_id))!.names.push(n.name);
  for (const node of groups.values()) {
    node.wire_ids.sort();
    node.via_ids.sort();
    node.names.sort();
  }
  return [...groups.values()];
}
