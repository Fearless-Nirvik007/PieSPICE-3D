import { definitions, isSemiconductor, valuedComponent, pinOffset, validReference, type Component } from "./components";
import { limit, presets, viewFor } from "./coordinates";
import { Junction } from "./junctions";
import { LayerStack, type Layer } from "./layers";
import { WorkspaceObjects, type Marker } from "./objects";
import { readFileText, requireProject as check, type Project } from "./project-format";
import { Via } from "./vias";
import type { Pin } from "./wires";

export function projectData(name: string, stack: LayerStack, items: WorkspaceObjects, view: Project["view"]): Project {
  return {
    format: "PieSPICE 3D", version: 1, name,
    circuit: items.snapshot(), drawing: items.drawing(),
    stack: {
      layers: stack.layers.map(layer => ({ id: layer.uuid, number: layer.id, hidden: layer.hidden })),
      active: stack.active.uuid, isolated: stack.isolated, next: stack.sequence,
    },
    view,
  };
}

export function blankProject() {
  const stack = new LayerStack();
  return projectData("Untitled", stack, new WorkspaceObjects(stack), {
    planar: false, lines: true, preset: "Default", spatial: viewFor(), plan: viewFor("Top"),
  });
}

export function validName(name: string) {
  return name.length > 0 && name.length <= 80 && !/[<>:"/\\|?*\p{C}]/u.test(name) &&
    !/\p{Z}/u.test(name.replaceAll(" ", "")) && !name.endsWith(".") && name.trim() === name &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name);
}

function validateView({ plan, spatial, preset }: Project["view"]) {
  for (const camera of [plan, spatial]) {
    check(camera.zoom >= 0.25 && camera.zoom <= 8, "Invalid camera zoom.");
    for (const direction of [camera, camera.frame]) {
      check(Math.abs(direction.azimuth) <= 360 && Math.abs(direction.elevation) <= 90, "Invalid camera orientation.");
      if (camera === plan) check(direction.azimuth === 0 && direction.elevation === 90, "Invalid 2D camera.");
    }
  }
  if (preset !== "Custom") {
    check(Object.hasOwn(presets, preset), "Unknown camera preset.");
    const expected = presets[preset as keyof typeof presets];
    check(Math.abs(expected.azimuth - spatial.azimuth) < 1e-10 &&
      Math.abs(expected.elevation - spatial.elevation) < 1e-10, "Camera and preset disagree.");
  }
}

type Device = Project["circuit"]["components"][number];
function component(part: Device, layer: Layer): Component {
  const type = (Object.keys(definitions) as (keyof typeof definitions)[])
    .find(key => definitions[key].kind === part.kind);
  check(type, "Unsupported component kind for " + part.reference + ".");
  const spec = definitions[type];
  check(!part.control_id || type === "cccs" || type === "ccvs", "Unexpected control on " + part.reference + ".");
  const { reference: name, rotation_deg: angle, terminals, parameters, x, y, id } = part;
  check(validReference(name, spec.prefix), "Invalid component reference.");
  check(terminals.length === spec.terminals.length && terminals.every((pin, i) => pin.name === spec.terminals[i]),
    "Incorrect terminal order on " + name + ".");
  check(parameters.length === spec.parameters.length && parameters.every((p, i) =>
    p.name === spec.parameters[i].name && p.unit === spec.parameters[i].unit), "Invalid parameter or unit on " + name + ".");
  const base = { id, name, layer, x, y, angle, terminals };
  if (type === "ground") return { ...base, type };
  const [dx, dy] = terminals.length >= 3 ? [2, 2] : pinOffset(angle);
  check(Math.abs(x) + Math.abs(dx) <= limit && Math.abs(y) + Math.abs(dy) <= limit, name + " extends outside the grid.");
  if (isSemiconductor(type)) {
    const model = parameters.map(({ value_si }, i) => {
      const rule = spec.parameters[i];
      check(rule.domain !== "positive" || value_si > 0, rule.label + " must be positive on " + name + ".");
      return value_si;
    });
    return { ...base, type, model };
  }
  const value = parameters[0].value_si;
  const parameter = spec.parameters[0];
  check(parameter.domain !== "positive" || value > 0, parameter.label + " must be positive on " + name + ".");
  return { ...base, ...valuedComponent(type, name, value, part.control_id) };
}

// Build a detached graph, resolving references only by UUID. No live editor
// state changes until validation and the user's replacement decision succeed.
export function prepareProject(source: string) {
  const data = readFileText(source);
  const { name, circuit, stack, drawing, view } = data;
  check(validName(name), "Invalid project name.");
  validateView(view);
  const ids = new Set([circuit.id]);
  function register(id: string) {
    check(!ids.has(id), "Duplicate record ID.");
    ids.add(id);
  }
  const names = new Set<string>();
  function label(name: string, prefix: string, next: number) {
    const suffix = name.slice(prefix.length);
    check(name.startsWith(prefix) && /^[1-9]\d*$/.test(suffix) && Number(suffix) < next && !names.has(name),
      "Invalid or duplicate drawing label.");
    names.add(name);
  }

  const layers = new Map<string, Layer>();
  const layerNames = new Set<string>();
  check(stack.layers.length === circuit.layers.length && stack.layers.length > 0, "Invalid layer count.");
  circuit.layers.forEach(({ id, name, z }, i) => {
    register(id);
    const meta = stack.layers[i];
    const key = name.normalize("NFC").toLowerCase();
    check(name.length <= 48 && !layerNames.has(key), "Invalid or duplicate layer name.");
    layerNames.add(key);
    check(meta.id === id && meta.number < stack.next &&
      (!i || (z > circuit.layers[i - 1].z && meta.number > stack.layers[i - 1].number)), "Invalid layer order.");
    layers.set(id, { id: meta.number, uuid: id, z, name, hidden: meta.hidden });
  });
  function layer(id: string) {
    const row = layers.get(id);
    check(row, "Unknown layer ID.");
    return row;
  }
  const active = layer(stack.active);
  const rows = [...layers.values()];
  check(stack.isolated ? rows.length > 1 : !active.hidden, "Invalid active layer.");

  const occupied = new Set<string>();
  function reserve(record: { layer_id: string; x: number; y: number }) {
    const key = record.layer_id + "/" + record.x + "/" + record.y;
    check(!occupied.has(key), "Two objects occupy the same grid point.");
    occupied.add(key);
    return layer(record.layer_id);
  }
  const objects = new Map<string, Marker | Component | Junction>();
  const endpoints = new Map<string, Pin>();
  function pins(part: Pin["part"]) {
    part.terminals.forEach((pin, index) => endpoints.set(pin.id, { part, index }));
  }
  for (const part of circuit.components) {
    register(part.id);
    for (const pin of part.terminals) register(pin.id);
    const item = component(part, reserve(part));
    const ref = item.name.toUpperCase();
    check(!names.has(ref), "Duplicate component reference.");
    names.add(ref);
    objects.set(item.id, item);
    pins(item);
  }
  for (const part of circuit.components) {
    if (part.control_id) check(objects.get(part.control_id)?.type === "source", "Invalid control on " + part.reference + ".");
  }
  for (const marker of drawing.markers) {
    label(marker.name, "M", drawing.next.marker);
    const { name, x, y, angle } = marker;
    objects.set(name, { type: "marker", name, x, y, angle, layer: reserve(marker) });
  }
  const pads = new Map(circuit.junctions.map(pad => [pad.id, pad]));
  for (const pad of circuit.junctions) {
    register(pad.id);
    reserve(pad);
  }
  function takePad(id: string) {
    const pad = pads.get(id);
    check(pad, "Unknown or reused junction ID.");
    pads.delete(id);
    return pad;
  }
  for (const { id, name } of drawing.junctions) {
    label(name, "J", drawing.next.junction);
    const pad = takePad(id);
    const row = layer(pad.layer_id);
    const dot = new Junction(name, row, { x: pad.x, y: pad.y, z: row.z }, id);
    objects.set(id, dot);
    pins(dot);
  }
  const items = drawing.order.map(id => {
    const item = objects.get(id);
    check(item, "Missing or repeated drawing object.");
    objects.delete(id);
    return item;
  });
  check(!objects.size, "Incomplete drawing order.");

  check(drawing.vias.length === circuit.vias.length, "Invalid via count.");
  const spans = new Map<string, [number, number][]>();
  const vias = circuit.vias.map(({ id, junction_ids }, i) => {
    register(id);
    const meta = drawing.vias[i];
    check(meta.id === id && junction_ids.length >= 2, "Invalid via record.");
    label(meta.name, "Via ", drawing.next.via);
    const contacts = junction_ids.map(takePad);
    const planes = contacts.map(pad => layer(pad.layer_id));
    const { x, y } = contacts[0];
    check(contacts.every((pad, n) => x === pad.x && y === pad.y && (!n || planes[n - 1].z < planes[n].z)),
      "Via contacts must align on distinct layers in height order.");
    const key = x + "/" + y;
    if (!spans.has(key)) spans.set(key, []);
    spans.get(key)!.push([planes[0].z, planes.at(-1)!.z]);
    const via = new Via(meta.name, planes, { x, y, z: planes[0].z }, id, junction_ids);
    via.contacts.forEach(pins);
    return via;
  });
  check(!pads.size, "Unassigned junction.");
  for (const group of spans.values()) {
    group.sort((a, b) => a[0] - b[0]);
    check(group.every(([z], i) => !i || group[i - 1][1] < z), "Overlapping via spans.");
  }

  check(drawing.routes.length === circuit.wires.length, "Invalid wire route count.");
  const wires = circuit.wires.map(({ id, start_id, end_id }, i) => {
    register(id);
    const route = drawing.routes[i];
    const start = endpoints.get(start_id), end = endpoints.get(end_id);
    check(route.id === id && start && end && start_id !== end_id, "Invalid wire endpoints or route ID.");
    label(route.name, "W", drawing.next.wire);
    check(start.part.layer === end.part.layer && route.bends.every(b => b.point.z === start.part.layer.z),
      "A wire and its bends must stay on one layer.");
    return { ...route, start, end };
  });

  return {
    name, view,
    install(target: LayerStack, workspace: WorkspaceObjects) {
      target.replace(rows, active, stack.isolated, stack.next);
      workspace.replace(circuit.id, items, vias, wires, drawing.next);
    },
  };
}
