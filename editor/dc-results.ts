import type { SolverFailure } from "./solver-failure";
import { definitions } from "./components";
import { extractNodes, type ConnectionContext } from "./connectivity";
import { numberNodes } from "./netlist";

type DeviceReading = {
  terminal_ids: string[];
  voltage_v: number;
  current_a: number;
  current_vector: string | null;
};

export type DCReport = {
  job: string;
  version: string | null;
  revision: string;
  analysis: string;
  request_sha256: string;
  warnings: string[];
} & ({ passed: true; readings: Record<string, number>; mapping: {
  schema_version: number;
  circuit_id: string;
  revision: string;
  voltage_by_id: Record<string, string>;
  devices: Record<string, DeviceReading>;
} } | { passed: false; message: string; failure: SolverFailure });

function requireMatch(ok: boolean) {
  if (!ok) throw new Error("Inconsistent DC result");
}

export async function requestDigest(body: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, "0")).join("");
}

// Cross-check the service against the committed editor graph before building any row.
// A matching set of SPICE vector names alone cannot identify a circuit.
export function checkedResults(snapshot: ConnectionContext["snapshot"], digest: string,
  report: DCReport & { passed: true }) {
  const { mapping, readings } = report;
  requireMatch(report.analysis === ".op" && report.request_sha256 === digest &&
    mapping.schema_version === 1 && mapping.circuit_id === snapshot.id &&
    /^[a-f0-9]{64}$/.test(report.revision) && mapping.revision === report.revision);

  const { names, parts, byPin } = numberNodes(snapshot, extractNodes(snapshot));
  const voltages = mapping.voltage_by_id;
  const vectors = new Map<string, string[]>();
  const devices = [];
  let linked = 0;
  function checkLink(id: string, key: string) {
    requireMatch(voltages[id] === key);
    linked++;
  }
  for (const part of parts) {
    if (part.kind === definitions.ground.kind) checkLink(part.id, "0");
    for (const pin of part.terminals) {
      const node = byPin.get(pin.id)!;
      const key = node.is_ground ? "0" : "v(" + names.get(node)!.toLowerCase() + ")";
      if (key !== "0") {
        if (!vectors.has(key)) vectors.set(key, []);
        vectors.get(key)!.push(part.reference + "." + pin.name);
      }
    }
  }
  for (const [node, name] of names) {
    const key = node.is_ground ? "0" : "v(" + name.toLowerCase() + ")";
    if (key !== "0" && !vectors.has(key)) continue; // Unused, unsolved conductor.
    for (const id of [...node.endpoint_ids, ...node.wire_ids, ...node.via_ids]) checkLink(id, key);
  }
  requireMatch(Object.keys(voltages).length === linked);

  for (const part of parts) {
    if (part.kind === definitions.ground.kind) continue;
    const device = mapping.devices[part.id];
    const [a, b] = part.terminals;
    requireMatch(Array.isArray(device.terminal_ids) && device.terminal_ids.length === 2 &&
      device.terminal_ids[0] === a.id && device.terminal_ids[1] === b.id);
    const potential = (id: string) => voltages[id] === "0" ? 0 : readings[voltages[id]];
    const drop = potential(a.id) - potential(b.id);
    const branch = part.kind === definitions.source.kind || part.kind === definitions.inductor.kind;
    const vector = branch ? "i(" + part.reference.toLowerCase() + ")" : null;
    if (vector) vectors.set(vector, part.terminals.map(pin => part.reference + "." + pin.name));
    const current = vector ? readings[vector] : part.kind === definitions.capacitor.kind ? 0 :
      drop / part.parameters[0].value_si;
    requireMatch(Number.isFinite(current) && Number.isFinite(drop) &&
      device.voltage_v === drop && device.current_a === current && device.current_vector === vector);
    devices.push({ ...device, kind: part.kind, id: part.id, reference: part.reference });
  }
  requireMatch(devices.length === Object.keys(mapping.devices).length);
  requireMatch(vectors.size === Object.keys(readings).length);
  const rows = Array.from(vectors, ([name, pins]) => {
    requireMatch(Number.isFinite(readings[name]));
    return { name, pins, value: readings[name] };
  });
  return { rows, devices, voltages, readings };
}
