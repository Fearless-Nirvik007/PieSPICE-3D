import { frequenciesMatch, type AC, type Spectrum } from "./ac";
import type { Timeline, Transient } from "./transient";
import type { Grid, Sweep } from "./dc-sweep";
import type { SolverFailure } from "./solver-failure";
import { definitions, semiconductorKind, type Semiconductor } from "./components";
import { extractNodes, type ConnectionContext } from "./connectivity";
import { numberNodes } from "./netlist";

type DeviceReading = {
  terminal_ids: string[];
  voltage_v: number;
  current_a: number;
  current_vector: string | null;
};

type Point = {
  readings: Record<string, number>;
  mapping: {
    schema_version: number;
    circuit_id: string;
    revision: string;
    voltage_by_id: Record<string, string>;
    devices: Record<string, DeviceReading>;
  };
};

type Metadata = {
  job: string;
  version: string | null;
  revision: string;
  request_sha256: string;
  warnings: string[];
};

export type DCReport = Metadata & (
  ({ analysis: ".op"; passed: true } & Point) |
  { analysis: ".dc"; passed: true; command: string; unit: string; sweep: Sweep;
    points: (Point & { value_si: number })[] } |
  { analysis: ".tran"; passed: true; transient: Transient; command: string; unit: string; drive: string;
    points: (Point & { time_s: number })[] } |
  { analysis: ".ac"; passed: true; ac: AC; command: string; executed: string; drive: string; unit: string;
    points: { frequency_hz: number; real: Point; imag: Point }[] } |
  { analysis: ".op" | ".dc" | ".tran" | ".ac"; passed: false; message: string; failure: SolverFailure }
);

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
  report: DCReport & { passed: true }, grid?: Grid | Timeline | Spectrum) {
  requireMatch(report.request_sha256 === digest && /^[a-f0-9]{64}$/.test(report.revision));
  const nodes = numberNodes(snapshot, extractNodes(snapshot));
  if (report.analysis === ".op") {
    requireMatch(!grid && !("points" in report));
    return [checkPoint(snapshot.id, nodes, report.revision, report)];
  }
  if (report.analysis === ".ac") {
    if (grid?.kind !== "ac") throw new Error("Unexpected AC report");
    const { spec } = grid;
    const executed = spec.scale === "dec" && grid.count === 1 ?
      [".ac lin 1", spec.start_hz, spec.start_hz].join(" ") : grid.command.replace(".ac lin 2 ", ".ac lin 3 ");
    requireMatch(!("mapping" in report) && !("readings" in report) && report.unit === "Hz" &&
      report.command === grid.command && report.executed === executed &&
      report.drive === grid.drive && Object.entries(spec).every(([key, value]) => report.ac[key as keyof AC] === value) &&
      Array.isArray(report.points) && frequenciesMatch(grid, report.points.map(p => p.frequency_hz)));
    return report.points.map(point => {
      const component = (axis: Point) => checkPoint(snapshot.id, nodes, report.revision, axis, undefined,
        point.frequency_hz, false, true);
      const real = component(point.real), imag = component(point.imag);
      const key = grid.reference[0].toUpperCase() === "V" ? "voltage_v" : "current_a";
      const angle = spec.phase_deg * Math.PI / 180;
      requireMatch(Math.hypot(point.real.mapping.devices[spec.source_id][key] - spec.magnitude * Math.cos(angle),
        point.imag.mapping.devices[spec.source_id][key] - spec.magnitude * Math.sin(angle)) <= spec.magnitude * 1e-9);
      return polar(real, imag);
    });
  }
  if (report.analysis === ".tran") {
    if (grid?.kind !== "tran") throw new Error("Unexpected transient");
    const { spec, limit, maxStep } = grid;
    const received = report.transient;
    requireMatch(!("mapping" in report) && !("readings" in report) && report.unit === "s" &&
      report.command === grid.command && report.drive === grid.drive &&
      received.step === spec.step && received.stop === spec.stop && received.start === spec.start &&
      received.maximum === spec.maximum && (spec.pulse === null ? received.pulse === null :
        Object.entries(spec.pulse).every(([key, value]) => received.pulse?.[key as keyof NonNullable<Transient["pulse"]>] === value)) &&
      Array.isArray(report.points) && report.points.length >= 2 && report.points.length <= limit);
    const tol = 64 * 2 ** (Math.floor(Math.log2(spec.stop)) - 52);
    let previous = spec.start;
    return report.points.map((point, index) => {
      const t = point.time_s;
      requireMatch(Number.isFinite(t) && t >= 0 && t - previous <= maxStep + tol &&
        (index ? t > previous : spec.start ? t >= spec.start - tol : t === 0));
      if (index === report.points.length - 1) requireMatch(Math.abs(t - spec.stop) <= tol);
      previous = t;
      const sample = checkPoint(snapshot.id, nodes, report.revision, point, undefined, t, true);
      const pulse = spec.pulse;
      if (pulse) {
        const source = point.mapping.devices[pulse.source_id];
        const voltage = grid.reference[0].toUpperCase() === "V";
        const common = voltage ? Math.max(...source.terminal_ids.map(pin =>
          Math.abs(sample.readings[sample.voltages[pin]] ?? 0))) : 0;
        const phase = Math.max(0, t - pulse.delay) % pulse.period;
        const end = pulse.rise + pulse.width + pulse.fall;
        const fraction = Math.max(0, Math.min(1, phase / pulse.rise, (end - phase) / pulse.fall));
        const change = pulse.level - pulse.initial;
        const allowance = 1e-9 * Math.max(Math.abs(pulse.initial), Math.abs(pulse.level)) +
          Math.abs(change) * tol / Math.min(pulse.rise, pulse.fall) + 16 * Number.EPSILON * common;
        const reading = voltage ? source.voltage_v : source.current_a;
        requireMatch(Math.abs(reading - (pulse.initial + change * fraction)) <= allowance);
      }
      return sample;
    });
  }
  if (grid?.kind !== "dc") throw new Error("Unexpected DC sweep");
  const { spec } = grid;
  requireMatch(!("mapping" in report) && !("readings" in report) &&
    report.unit === grid.unit && report.command === grid.command &&
    report.sweep.source_id === spec.source_id && report.sweep.start === spec.start &&
    report.sweep.stop === spec.stop && report.sweep.step === spec.step &&
    Array.isArray(report.points) && report.points.length === grid.count);
  return report.points.map((point, i) => {
    const value = point.value_si;
    requireMatch(Number.isFinite(value) && Math.abs(value - (spec.start + i * spec.step)) <= grid.tolerance);
    return checkPoint(snapshot.id, nodes, report.revision, point, grid, value);
  });
}

function checkPoint(id: string, nodes: ReturnType<typeof numberNodes>, revision: string, point: Point,
  grid?: Grid, bias?: number, transient = false, ac = false) {
  const { mapping, readings } = point;
  requireMatch(mapping.schema_version === 1 && mapping.circuit_id === id && mapping.revision === revision);
  const { names, parts, byPin } = nodes;
  const voltages = mapping.voltage_by_id;
  const vectors = new Map<string, string[]>();
  const devices = [];
  const modelVectors = new Map<string, Semiconductor>();
  const byId = new Map(parts.map(p => [p.id, p]));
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
    const [a, b, c, d] = part.terminals;
    requireMatch(Array.isArray(device.terminal_ids) && device.terminal_ids.length === part.terminals.length &&
      part.terminals.every((pin, i) => device.terminal_ids[i] === pin.id));
    const potential = (id: string) => voltages[id] === "0" ? 0 : readings[voltages[id]];
    const { kind } = part;
    const type = semiconductorKind(kind);
    const drop = potential(a.id) - potential(type && c ? c.id : b.id);
    const swept = part.id === grid?.spec.source_id;
    const value = swept ? bias! : part.parameters[0].value_si;
    if (swept && grid?.unit === "V") {
      const scale = Math.max(Math.abs(potential(a.id)), Math.abs(potential(b.id)), Math.abs(value));
      const limit = 16 * Number.EPSILON * scale;
      requireMatch(limit < Math.abs(grid.spec.step) / 4 && Math.abs(drop - value) <= limit);
    }
    let current: number;
    let vector: string | null = null;
    if (ac && (type || kind === definitions.capacitor.kind || kind === definitions.current.kind)) {
      vector = "i(v." + part.reference.toLowerCase() + ")";
      vectors.set(vector, [part.reference + "." + a.name]);
      current = readings[vector];
    } else if (transient && (kind === definitions.capacitor.kind || kind === definitions.current.kind)) {
      const cap = kind === definitions.capacitor.kind;
      vector = "i(@" + part.reference.toLowerCase() + (cap ? "[i])" : "[current])");
      vectors.set(vector, [a, b].map(pin => part.reference + "." + pin.name));
      current = readings[vector];
    } else if (type) {
      const key = type === "npn" || type === "pnp" ? "ic" : "id";
      vector = "i(@" + part.reference.toLowerCase() + "[" + key + "])";
      vectors.set(vector, [part.reference + "." + a.name]);
      modelVectors.set(vector, type);
      current = readings[vector] * (type === "pmos" ? -1 : 1);
    } else if (kind === definitions.resistor.kind) current = drop / value;
    else if (kind === definitions.capacitor.kind) current = 0;
    else if (kind === definitions.current.kind) current = value;
    else if (kind === definitions.vccs.kind) current = value * (potential(c.id) - potential(d.id));
    else if (kind === definitions.cccs.kind) {
      const control = byId.get(part.control_id ?? "");
      if (control?.kind !== definitions.source.kind) throw new Error("Invalid control");
      current = value * readings["i(" + control.reference.toLowerCase() + ")"];
    } else if ([definitions.source, definitions.inductor, definitions.vcvs, definitions.ccvs].some(p => p.kind === kind)) {
      vector = "i(" + part.reference.toLowerCase() + ")";
      vectors.set(vector, [a, b].map(pin => part.reference + "." + pin.name));
      current = readings[vector];
    } else throw new Error("Unsupported DC device");
    requireMatch(Number.isFinite(current) && Number.isFinite(drop) &&
      device.voltage_v === drop && device.current_a === current && device.current_vector === vector);
    devices.push({ ...device, kind: part.kind, id: part.id, reference: part.reference });
  }
  requireMatch(devices.length === Object.keys(mapping.devices).length);
  requireMatch(vectors.size === Object.keys(readings).length);
  const rows = Array.from(vectors, ([name, pins]) => {
    requireMatch(Number.isFinite(readings[name]));
    return { name, pins, type: modelVectors.get(name), value: readings[name] };
  });
  return { rows, devices, voltages, readings, bias, transient, phases: undefined as Phases | undefined };
}

type Phases = {
  vectors: Record<string, number | null>;
  devices: Record<string, { v: number | null; i: number | null }>;
};

function polar(real: ReturnType<typeof checkPoint>, imag: ReturnType<typeof checkPoint>) {
  const phases: Phases = { vectors: {}, devices: {} };
  function angle(x: number, y: number) {
    return x === 0 && y === 0 ? null : Math.atan2(y, x) * 180 / Math.PI;
  }
  function magnitude(x: number, y: number) {
    const m = Math.hypot(x, y);
    requireMatch(Number.isFinite(m));
    return m;
  }
  const readings: Record<string, number> = {};
  const rows = real.rows.map(row => {
    const y = imag.readings[row.name];
    phases.vectors[row.name] = angle(row.value, y);
    readings[row.name] = magnitude(row.value, y);
    return { ...row, value: readings[row.name] };
  });
  const devices = real.devices.map((part, index) => {
    const other = imag.devices[index];
    phases.devices[part.id] = {
      v: angle(part.voltage_v, other.voltage_v), i: angle(part.current_a, other.current_a),
    };
    return { ...part, voltage_v: magnitude(part.voltage_v, other.voltage_v),
      current_a: magnitude(part.current_a, other.current_a) };
  });
  return { ...real, rows, devices, readings, phases };
}
