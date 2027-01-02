import { definitions, semiconductorKind, validReference } from "./components";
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
  const devices = new Map(parts.map(part => [part.id, part]));
  const lines = ["* PieSPICE 3D"];
  const models: string[] = [];
  for (const part of parts) {
    if (part.kind === definitions.ground.kind) continue;
    const spec = Object.values(definitions).find(item => item.kind === part.kind);
    const value = part.parameters[0]?.value_si;
    if (!spec || !validReference(part.reference, spec.prefix) ||
        !Number.isFinite(value) || (spec.parameters[0].domain === "positive" && value <= 0)) throw new Error("Unsupported netlist device");
    const tokens = [part.reference, ...part.terminals.map(pin => names.get(byPin.get(pin.id)!)!)];
    const type = semiconductorKind(part.kind);
    if (type) {
      const model = "PS_" + part.reference;
      const family = type === "diode" ? "D" : type.toUpperCase();
      const fields = spec.prefix === "M" ? ["LEVEL=1"] : [];
      tokens.push(model);
      for (const [i, rule] of spec.parameters.entries()) {
        const number = part.parameters[i]?.value_si;
        if (!Number.isFinite(number) || (rule.domain === "positive" && number <= 0)) throw new Error("Invalid model");
        const target = rule.name === "w" || rule.name === "l" ? tokens : fields;
        target.push(rule.name.toUpperCase() + "=" + number);
      }
      models.push(".model " + model + " " + family + " (" + fields.join(" ") + ")");
      lines.push(tokens.join(" "));
      continue;
    }
    if (spec.prefix === "V" || spec.prefix === "I") tokens.push("DC");
    if (spec.prefix === "F" || spec.prefix === "H") {
      const control = devices.get(part.control_id ?? "");
      if (control?.kind !== definitions.source.kind) throw new Error("Invalid controlling source");
      tokens.push(control.reference);
    }
    lines.push([...tokens, value].join(" "));
  }
  for (const model of models) lines.push(model);
  lines.push(".end");
  return { text: lines.join("\n") + "\n", errors, warnings, devices: lines.length - models.length - 2 };
}
