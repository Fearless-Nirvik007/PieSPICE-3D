import { definitions, validReference } from "./components";
import type { ConnectionContext, ElectricalNode } from "./connectivity";
import { checkCircuit } from "./diagnostics";

type Circuit = ConnectionContext["snapshot"];

function orderedParts(snapshot: Circuit) {
  return [...snapshot.components].sort((a, b) => {
    const x = a.reference.toUpperCase(), y = b.reference.toUpperCase();
    return x < y ? -1 : x > y ? 1 : 0;
  });
}

// Assign names in device and pin order, independent of UUIDs, placement and camera.
// The inspector can also trace unused conductors. Number these last.
export function numberNodes(snapshot: Circuit, nodes: ElectricalNode[]) {
  const byPin = new Map<string, ElectricalNode>();
  for (const node of nodes) for (const id of node.endpoint_ids) byPin.set(id, node);
  const names = new Map<ElectricalNode, string>();
  let next = 1;
  function assign(node: ElectricalNode) {
    if (!names.has(node)) names.set(node, node.is_ground ? "0" : "N" + next++);
  }
  const parts = orderedParts(snapshot);
  for (const part of parts) {
    for (const pin of part.terminals) assign(byPin.get(pin.id)!);
  }
  for (const node of nodes) assign(node);
  return { names, byPin, parts };
}

// Accept only the committed, library-checked editor model. Never interpolate
// project titles, layer names, user directives or display units into the deck.
export function generateNetlist({ snapshot, nodes }: Pick<ConnectionContext, "snapshot" | "nodes">) {
  const issues = checkCircuit(snapshot, nodes);
  const errors = issues.filter(issue => issue.severity === "error").length;
  const warnings = issues.length - errors;
  if (errors) return { text: "", errors, warnings, devices: 0 };

  const { names, byPin, parts } = numberNodes(snapshot, nodes);
  const lines = ["* PieSPICE 3D"];
  for (const part of parts) {
    if (part.kind === definitions.ground.kind) continue;
    const source = part.kind === definitions.source.kind;
    const spec = source ? definitions.source : definitions.resistor;
    const value = part.parameters[0]?.value_si;
    if (part.kind !== spec.kind || !validReference(part.reference, spec.prefix) ||
        !Number.isFinite(value) || (!source && value <= 0)) throw new Error("Unsupported netlist device");
    const [a, b] = part.terminals.map(pin => names.get(byPin.get(pin.id)!)!);
    lines.push([part.reference, a, b, (source ? "DC " : "") + value].join(" "));
  }
  lines.push(".end");
  return { text: lines.join("\n") + "\n", errors, warnings, devices: lines.length - 2 };
}
