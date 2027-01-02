import type { ChangeSet } from "./history";
import { limit, type GridPoint, type gridProjection } from "./coordinates";
import type { Layer, LayerStack } from "./layers";
import { componentRecord, pinOffset, type Component } from "./components";
import { Junction, drawJunction, cutAt, segment } from "./junctions";
import { pinPoint, terminal, wireRecord, type Pin, type Route, type Wire } from "./wires";
import { Via, ViaContact } from "./vias";
import { drawVia } from "./via-view";
import { drawComponent, componentDistance } from "./component-view";

// Session annotations. Layer membership is independent of names and display heights.
export type Marker = {
  type: "marker";
  readonly name: string;
  readonly layer: Layer;
  x: number;
  y: number;
  angle: number;
};

type Projection = ReturnType<typeof gridProjection>;
export type WorkspaceItem = Marker | Component | ViaContact | Junction;
export const position = (item: WorkspaceItem) => ({ x: item.x, y: item.y, z: item.layer.z });

export class WorkspaceObjects {
  private items: (Marker | Component | Junction)[] = [];
  private nextJunction = 1;
  private vias: Via[] = [];
  private nextVia = 1;
  private circuitId: string = crypto.randomUUID();
  private next = 1;
  private nextWire = 1;
  private wires: Wire[] = [];
  selected?: WorkspaceItem;
  selectedWire?: Wire;

  constructor(private stack: LayerStack) {}

  drawing() {
    return {
      order: this.items.map(item => item.type === "marker" ? item.name : item.id),
      markers: this.items.flatMap(item => item.type === "marker" ? [{
        name: item.name, layer_id: item.layer.uuid, x: item.x, y: item.y, angle: item.angle,
      }] : []),
      junctions: this.items.flatMap(item => item.type === "junction" ? [{ id: item.id, name: item.name }] : []),
      vias: this.vias.map(({ id, name }) => ({ id, name })),
      routes: this.wires.map(({ id, name, bends, xFirst }) => ({ id, name, bends, xFirst })),
      next: { marker: this.next, junction: this.nextJunction, via: this.nextVia, wire: this.nextWire },
    };
  }

  replace(id: string, items: (Marker | Component | Junction)[], vias: Via[], wires: Wire[],
    next: ReturnType<WorkspaceObjects["drawing"]>["next"]) {
    this.circuitId = id;
    this.items = items;
    this.vias = vias;
    this.wires = wires;
    this.next = next.marker;
    this.nextJunction = next.junction;
    this.nextVia = next.via;
    this.nextWire = next.wire;
    this.selected = this.selectedWire = undefined;
  }

  track(changes: ChangeSet) {
    changes.list(() => this.items, items => this.items = items);
    changes.list(() => this.vias, vias => this.vias = vias);
    changes.list(() => this.wires, wires => this.wires = wires);
    for (const item of this.items) {
      changes.field(item, "x");
      changes.field(item, "y");
      changes.field(item, "angle");
      if (item.type === "marker" || item.type === "junction") continue;
      changes.field(item, "name");
      if ("model" in item) changes.field(item, "model");
      if (item.type === "capacitor") changes.field(item, "farads");
      if (item.type === "inductor") changes.field(item, "henries");
      if (item.type === "resistor") changes.field(item, "ohms");
      if (item.type === "source") changes.field(item, "volts");
      if (item.type === "current") changes.field(item, "amps");
      if ("gain" in item) changes.field(item, "gain");
      if (item.type === "cccs" || item.type === "ccvs") changes.field(item, "controlId");
    }
    for (const via of this.vias) {
      changes.field(via, "x");
      changes.field(via, "y");
      changes.list(() => via.contacts, contacts => via.contacts = contacts);
    }
    // Splitting replaces whole routes. Committed bends and pins are immutable.
    for (const wire of this.wires) {
      changes.field(wire, "start");
      changes.field(wire, "end");
      changes.field(wire, "bends");
      changes.field(wire, "xFirst");
    }
  }

  get active() {
    const contacts = this.vias.flatMap(via => via.contacts.filter(c => c.layer === this.stack.active));
    return [...this.items.filter(item => item.layer === this.stack.active), ...contacts];
  }

  get pins(): Pin[] {
    return this.active.flatMap(part => part.type === "marker" ? [] :
      part.terminals.map((_, index) => ({ part, index })));
  }

  get activeWires() {
    return this.wires.filter(wire => wire.start.part.layer === this.stack.active);
  }

  visibleWires(layers: readonly Layer[]) {
    return this.wires.filter(wire => layers.includes(wire.start.part.layer));
  }

  connect(route: Route, end: Pin): Wire | string {
    const active = this.active;
    const valid = (pin: Pin) => active.includes(pin.part) &&
      Number.isInteger(pin.index) && !!terminal(pin);
    if (!valid(route.start) || !valid(end)) return "Select pins on the active layer.";
    const a = terminal(route.start);
    const b = terminal(end);
    if (a === b) return "Choose a different pin.";
    const duplicate = this.wires.find(w => (terminal(w.start) === a && terminal(w.end) === b) ||
      (terminal(w.start) === b && terminal(w.end) === a));
    if (duplicate) return duplicate.name + " already joins those pins.";
    const wire = { ...route, bends: route.bends.slice(), end, id: crypto.randomUUID(), name: "W" + this.nextWire++ };
    this.wires.push(wire);
    return wire;
  }

  removeWire(wire: Wire) {
    this.wires = this.wires.filter(other => other !== wire);
    if (this.selectedWire === wire) this.selectedWire = undefined;
  }

  attached(item: WorkspaceItem) {
    return this.wires.filter(wire => wire.start.part === item || wire.end.part === item);
  }

  junctionProblem(point: GridPoint | null) {
    const issue = this.problem(point);
    if (issue || !point) return issue;
    if (this.pins.some(pin => {
      const p = pinPoint(pin);
      return p.x === point.x && p.y === point.y;
    })) return "A pin is here. Wire to it directly or choose another point.";
    return "";
  }

  crossing(point: GridPoint) {
    return this.activeWires.filter(w => cutAt(w, point));
  }

  insertJunction(point: GridPoint, chosen: Wire[]) {
    const issue = this.junctionProblem(point);
    if (issue) return issue;
    const crossing = new Set(this.crossing(point));
    if (chosen.some(w => !crossing.has(w)) || new Set(chosen).size !== chosen.length ||
        (crossing.size && !chosen.length)) return "Select wires at this point.";
    const dot = new Junction("J" + this.nextJunction++, this.stack.active, point);
    const pin = { part: dot, index: 0 };
    this.items.push(dot);
    for (const wire of chosen) {
      const { left, right } = cutAt(wire, point)!;
      this.wires.push({ id: crypto.randomUUID(), name: "W" + this.nextWire++,
        start: pin, end: wire.end, ...segment(right) });
      Object.assign(wire, segment(left), { end: pin });
    }
    this.selected = dot;
    return "";
  }

  // Labels are display-only. Connectivity always uses the endpoint identifiers.
  endpointLabels() {
    const labels = new Map<string, { layer: number; pin: string }>();
    for (const item of this.items) {
      if (item.type === "marker") continue;
      for (const pin of item.terminals) {
        const name = item.type === "junction" ? item.name : item.name + "." + pin.name;
        labels.set(pin.id, { layer: item.layer.id, pin: name });
      }
    }
    for (const via of this.vias) {
      for (const pad of via.contacts) labels.set(pad.id, { layer: pad.layer.id, pin: via.name });
    }
    return labels;
  }

  viaDraft(layers: readonly Layer[], point: GridPoint) {
    const via = new Via("Via " + this.nextVia, layers, point);
    const active = via.contacts.find(c => c.layer === this.stack.active);
    if (!active) throw new Error("The active layer must be a via contact.");
    return active;
  }

  // Reserve the footprint on contacted layers only. A skipped plane has no pad.
  private viaProblem(point: GridPoint, layers: readonly Layer[], via: Via) {
    if (layers.length < 2 || new Set(layers).size !== layers.length ||
        !layers.includes(this.stack.active) || layers.some(layer => !this.stack.layers.includes(layer))) {
      return "Choose the active layer and at least one other distinct layer.";
    }
    const occupied = this.items.find(item => layers.includes(item.layer) &&
      item.x === point.x && item.y === point.y);
    if (occupied) return occupied.name + " occupies this point on L" + occupied.layer.id + ".";
    const heights = layers.map(l => l.z);
    const conflict = this.vias.find(other => other !== via && other.x === point.x && other.y === point.y &&
      other.contacts[0].layer.z <= Math.max(...heights) && other.contacts.at(-1)!.layer.z >= Math.min(...heights));
    return conflict ? "This span overlaps " + conflict.name + ". Choose another point." : "";
  }

  editVia(contact: ViaContact, layers: Layer[]) {
    if (!this.active.includes(contact)) return "Select a via on the active layer.";
    const via = contact.via;
    const issue = this.viaProblem(position(contact), layers, via);
    if (issue) return issue;
    if (via.contacts.some(c => !layers.includes(c.layer) && this.attached(c).length)) {
      return "Remove the wires on that contact before removing its layer from the via.";
    }
    via.contacts = this.stack.layers.filter(layer => layers.includes(layer)).map(layer =>
      via.contacts.find(c => c.layer === layer) ?? new ViaContact(via, layer));
    return "";
  }

  viaWires(via: Via) {
    return this.wires.filter(w => (w.start.part.type === "via" && w.start.part.via === via) ||
      (w.end.part.type === "via" && w.end.part.via === via));
  }

  layerLoss() {
    const affected = this.active.filter(item => item.type === "via");
    const removed = affected.filter(c => c.via.contacts.length === 2);
    const remote = new Set(removed.flatMap(c => this.viaWires(c.via))
      .filter(w => w.start.part.layer !== this.stack.active));
    return { removed, reduced: affected.length - removed.length, remote: remote.size };
  }

  // Include hidden layers. Annotations and uncommitted previews stay out of circuit data.
  snapshot() {
    return {
      id: this.circuitId, schema_version: 1,
      layers: this.stack.layers.map(({ uuid, name, z }) => ({ id: uuid, name, z })),
      components: this.items.flatMap(item => item.type !== "marker" && item.type !== "junction" ? [componentRecord(item)] : []),
      junctions: [
        ...this.vias.flatMap(v => v.contacts.map(c => c.record())),
        ...this.items.flatMap(item => item.type === "junction" ? [item.record()] : []),
      ],
      wires: this.wires.map(wireRecord), vias: this.vias.map(v => v.record()), nets: [],
    };
  }

  referenceTaken(name: string, except?: Component) {
    return this.items.some(item => item !== except && item.name.toLowerCase() === name.toLowerCase());
  }

  nextReference(prefix: string) {
    let n = 1;
    while (this.referenceTaken(prefix + n)) n++;
    return prefix + n;
  }

  get voltageSources() {
    return this.items.filter(item => item.type === "source");
  }

  controlsOf(ids: Set<string>) {
    return this.items.filter(item => "controlId" in item && item.controlId && ids.has(item.controlId));
  }

  private clearControls(ids: Set<string>) {
    for (const item of this.controlsOf(ids)) {
      if ("controlId" in item) item.controlId = undefined;
    }
  }

  syncLayers() {
    const removed = this.voltageSources.filter(v => !this.stack.layers.includes(v.layer));
    if (removed.length) this.clearControls(new Set(removed.map(v => v.id)));
    this.items = this.items.filter(item => this.stack.layers.includes(item.layer));
    for (const via of this.vias) via.contacts = via.contacts.filter(c => this.stack.layers.includes(c.layer));
    this.vias = this.vias.filter(via => via.contacts.length >= 2);
    const contacts = new Set(this.vias.flatMap(via => via.contacts));
    const exists = (pin: Pin) => pin.part.type !== "via" || contacts.has(pin.part);
    this.wires = this.visibleWires(this.stack.layers).filter(w => exists(w.start) && exists(w.end));
    if (this.selected && !this.active.includes(this.selected)) this.selected = undefined;
    if (this.selectedWire && !this.activeWires.includes(this.selectedWire)) this.selectedWire = undefined;
  }

  at(point: GridPoint) {
    return this.active.find(item => item.x === point.x && item.y === point.y);
  }

  // Pick the nearest center in screen pixels, even at oblique viewing angles.
  hit(view: Projection, x: number, y: number) {
    if (view.edgeOn) return;
    let nearest: WorkspaceItem | undefined;
    let distance = 12;
    for (const item of this.active) {
      const center = view.project(item.x, item.y);
      const d = item.type !== "marker" && item.type !== "via" && item.type !== "junction" ? componentDistance(item, view, x, y) :
        Math.hypot(center.x - x, center.y - y);
      if (d <= distance) {
        distance = d;
        nearest = item;
      }
    }
    return nearest;
  }

  problem(point: GridPoint | null, item?: WorkspaceItem, angle = item?.angle ?? 0) {
    const layer = this.stack.active;
    if (!point || point.z !== layer.z || Math.max(Math.abs(point.x), Math.abs(point.y)) > limit ||
        !Number.isInteger(point.x) || !Number.isInteger(point.y)) return "Choose a point inside the grid.";
    if (item && item.layer !== layer) return "Select an object on this layer.";
    if (item?.type === "via") return this.viaProblem(point, item.via.contacts.map(c => c.layer), item.via);
    if (item && item.type !== "marker" && item.type !== "junction" && item.type !== "ground") {
      const [dx, dy] = item.terminals.length >= 3 ? [2, 2] : pinOffset(angle);
      if (Math.abs(point.x) + Math.abs(dx) > limit || Math.abs(point.y) + Math.abs(dy) > limit) {
        if ("model" in item) return "All device pins must fit inside the grid.";
        if (item.terminals.length === 4) return "All four source pins must fit inside the grid.";
        return "Both " + item.type + " terminals must fit inside the grid.";
      }
    }
    const occupied = this.at(point);
    if (occupied && occupied !== item) return occupied.name + " occupies this point. Choose another.";
    return "";
  }

  put(point: GridPoint | null, moving?: WorkspaceItem, pending?: Component | ViaContact) {
    const issue = this.problem(point, moving ?? pending);
    if (issue || !point) return issue;
    const { x, y } = point;
    const target = moving ?? pending;
    if (target?.type === "via") {
      const via = target.via;
      if (moving ? !this.active.includes(target) : this.vias.includes(via)) return "Choose an available via.";
      via.x = x;
      via.y = y;
      if (!moving) {
        via.contacts.sort((a, b) => a.layer.z - b.layer.z);
        this.vias.push(via);
        this.nextVia++;
      }
      this.selected = target;
    } else if (target && moving) {
      target.x = x;
      target.y = y;
      this.selected = target;
    } else {
      // Direction markers and MOSFETs share the M namespace in the object picker.
      if (!pending) while (this.referenceTaken("M" + this.next)) this.next++;
      this.selected = pending && pending.type !== "via" ? { ...pending, x, y } :
        { type: "marker", name: "M" + this.next++, layer: this.stack.active, x, y, angle: 0 };
      this.items.push(this.selected);
    }
    return "";
  }

  remove() {
    if (this.selected?.type === "via") {
      const via = this.selected.via;
      const attached = new Set(this.viaWires(via));
      this.wires = this.wires.filter(w => !attached.has(w));
      this.vias = this.vias.filter(other => other !== via);
      this.selected = undefined;
      return;
    }
    if (this.selected?.type === "source") this.clearControls(new Set([this.selected.id]));
    this.wires = this.wires.filter(wire => wire.start.part !== this.selected && wire.end.part !== this.selected);
    this.items = this.items.filter(item => item !== this.selected);
    this.selected = undefined;
  }

  draw(svg: SVGSVGElement, view: Projection, visible: Layer[], preview?: GridPoint) {
    const ns = "http://www.w3.org/2000/svg";
    const active = this.stack.active;
    const context = this.items.filter(item => item.layer !== active && visible.includes(item.layer));
    const sources = new Map(this.voltageSources.map(source => [source.id, source.name]));
    const ordered = [...context, ...this.active.filter(item => item !== this.selected)];
    if (this.selected) ordered.push(this.selected);
    for (const via of this.vias) {
      const selected = this.selected?.type === "via" && this.selected.via === via;
      drawVia(svg, view, via, visible, active, selected ? "selected" : "", selected ? preview : undefined);
    }
    for (const item of ordered) {
      if (item.type === "via") continue;
      const selected = item === this.selected;
      const { x, y, z } = selected && preview ? preview : position(item);
      if (item.type === "junction") {
        drawJunction(svg, view, { x, y, z }, item.name,
          item.layer !== active ? "context" : selected ? "selected" : "", item.id);
        continue;
      }
      if (item.type !== "marker") {
        const state = item.layer !== active ? "context" : selected ? "selected" : "";
        drawComponent(svg, view, item, { x, y, z }, state, sources);
        continue;
      }
      const center = view.project(x, y, z);
      const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][item.angle / 90];
      const tip = view.project(x + dx, y + dy, z);
      const vx = tip.x - center.x;
      const vy = tip.y - center.y;
      const group = document.createElementNS(ns, "g");
      group.classList.add("direction");
      group.classList.toggle("context", item.layer !== active);
      group.classList.toggle("selected", selected);
      group.setAttribute("transform", "translate(" + center.x + " " + center.y + ")");
      const disk = document.createElementNS(ns, "circle");
      disk.setAttribute("r", "11");
      group.append(disk);
      if (selected) {
        const ring = document.createElementNS(ns, "circle");
        ring.classList.add("ring");
        ring.setAttribute("r", "15");
        group.append(ring);
      }
      const arrow = document.createElementNS(ns, "path");
      // A direction parallel to the viewing ray has no screen angle.
      arrow.setAttribute("d", Math.hypot(vx, vy) < 1e-6 ? "M-2-2h4v4h-4Z" : "M-6-1.5H1V-5L7 0 1 5V1.5H-6Z");
      arrow.setAttribute("transform", "rotate(" + Math.atan2(vy, vx) * 180 / Math.PI + ")");
      const label = document.createElementNS(ns, "text");
      label.setAttribute("x", "19");
      label.textContent = item.name;
      group.append(arrow, label);
      svg.append(group);
    }
  }
}
