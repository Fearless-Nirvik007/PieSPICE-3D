// Version 1 is plain UTF-8 JSON. Validate the whole document before constructing
// editor objects. Closed record shapes prevent silent loss of newer fields.
import { limit } from "./coordinates";

export const maxProjectBytes = 10 * 1024 * 1024;

export function requireProject(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

type Reader<T> = (value: unknown, path: string) => T;
function scalar<T>(accept: (value: unknown) => boolean, expected: string): Reader<T> {
  return (value, path) => {
    requireProject(accept(value), "Expected " + expected + " at " + path + ".");
    return value as T;
  };
}

function list<T>(read: Reader<T>): Reader<T[]> {
  return (value, path) => {
    requireProject(Array.isArray(value), "Expected an array at " + path + ".");
    return value.map((item, i) => read(item, path + "[" + i + "]"));
  };
}

function record<T>(shape: { [K in keyof T]: Reader<T[K]> }): Reader<T> {
  return (value, path) => {
    requireProject(value && typeof value === "object" && !Array.isArray(value), "Invalid record at " + path + ".");
    const data = value as Record<string, unknown>;
    const fields = Object.keys(shape) as (keyof T & string)[];
    requireProject(Object.keys(data).length === fields.length && fields.every(k => Object.hasOwn(data, k)),
      "Missing or unexpected fields at " + path + ".");
    const result = {} as T;
    for (const key of fields) result[key] = shape[key](data[key], path + "." + key);
    return result;
  };
}

const text = scalar<string>(v => typeof v === "string" && v.length > 0 && v.length <= 128 &&
  v === v.trim() && !/[\p{C}\p{Z}]/u.test(v.replaceAll(" ", "")), "printable text");
const uuid = scalar<string>(v => typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v), "a UUIDv4");
const bool = scalar<boolean>(v => typeof v === "boolean", "a boolean");
const version = scalar<number>(v => v === 1, "version 1");
const number = scalar<number>(v => typeof v === "number" && Number.isFinite(v) &&
  Math.abs(v) <= Number.MAX_SAFE_INTEGER, "a finite number in range");
const positive = scalar<number>(v => Number.isSafeInteger(v) && Number(v) > 0 && Number(v) < 1e9, "a positive index");
const height = scalar<number>(v => Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) < 5e9 &&
  Number(v) % 5 === 0, "a layer height");
const xy = scalar<number>(v => Number.isSafeInteger(v) && Math.abs(Number(v)) <= limit, "a grid coordinate");
const angle = scalar<number>(v => typeof v === "number" && [0, 90, 180, 270].includes(v), "a quarter turn");
const angles = { azimuth: number, elevation: number };
const camera = record({ ...angles, frame: record(angles), zoom: number, panX: number, panY: number });
const label = { id: uuid, name: text };
const position = { layer_id: uuid, x: xy, y: xy };
const bend = record({ point: record({ x: xy, y: xy, z: height }), xFirst: bool });
const device = {
  id: uuid, kind: text, reference: text, ...position, rotation_deg: angle,
  terminals: list(record(label)),
  parameters: list(record({ name: text, unit: text, value_si: number })),
};
const plainDevice = record(device);
const linkedDevice = record({ ...device, control_id: uuid });
const readDevice: Reader<ReturnType<typeof plainDevice> & { control_id?: string }> = (value, path) =>
  value && typeof value === "object" && Object.hasOwn(value, "control_id") ?
    linkedDevice(value, path) : plainDevice(value, path);
const readProject = record({
  format: scalar<string>(v => v === "PieSPICE 3D", "a PieSPICE 3D project"),
  version, name: text,
  circuit: record({
    id: uuid, schema_version: version,
    layers: list(record({ ...label, z: height })),
    components: list(readDevice),
    junctions: list(record({ id: uuid, ...position })),
    wires: list(record({ id: uuid, start_id: uuid, end_id: uuid })),
    vias: list(record({ id: uuid, junction_ids: list(uuid) })),
    nets: scalar<never[]>(v => Array.isArray(v) && !v.length, "an empty named-net list"),
  }),
  drawing: record({
    order: list(text), markers: list(record({ name: text, ...position, angle })),
    junctions: list(record(label)), vias: list(record(label)),
    routes: list(record({ ...label, xFirst: bool, bends: list(bend) })),
    next: record({ marker: positive, junction: positive, via: positive, wire: positive }),
  }),
  stack: record({
    layers: list(record({ id: uuid, number: positive, hidden: bool })),
    active: uuid, isolated: bool, next: positive,
  }),
  view: record({ lines: bool, planar: bool, preset: text, spatial: camera, plan: camera }),
});
export type Project = ReturnType<typeof readProject>;

// JSON.parse alone silently overwrites duplicate fields and can round a
// nonzero exponent to zero. Scan valid JSON tokens while their spelling exists.
function checkTokens(source: string) {
  const fields: Set<string>[] = [];
  const token = /"(?:[^"\\]|\\.)*"|[{}]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  for (const match of source.matchAll(token)) {
    const raw = match[0];
    if (raw === "{") fields.push(new Set());
    else if (raw === "}") fields.pop();
    else if (raw[0] === '"') {
      let end = match.index + raw.length;
      while (end < source.length && /\s/.test(source[end])) end++;
      if (source[end] !== ":") continue;
      const key = JSON.parse(raw);
      const keys = fields.at(-1)!;
      requireProject(!keys.has(key), "Duplicate JSON field.");
      keys.add(key);
    } else if (Number(raw) === 0 && /[1-9]/.test(raw.split(/[eE]/)[0])) {
      throw new Error("A project number is too small to represent.");
    }
  }
}

export function readFileText(source: string): Project {
  requireProject(new TextEncoder().encode(source).length <= maxProjectBytes, "Project exceeds 10 MiB.");
  let data: unknown;
  try { data = JSON.parse(source); }
  catch { throw new Error("Invalid or incomplete project JSON."); }
  checkTokens(source);
  return readProject(data, "project");
}
