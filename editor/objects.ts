import { limit, type GridPoint, type gridProjection } from "./coordinates";
import type { Layer, LayerStack } from "./layers";
import { componentRecord, pinOffset, type Component } from "./components";
import { terminal, wireRecord, type Pin, type Route, type Wire } from "./wires";
import { drawComponent, componentDistance } from "./component-view";

// Session annotations. Layer membership is independent of names and display heights.
type Marker = {
  type: "marker";
  readonly name: string;
  readonly layer: Layer;
  x: number;
  y: number;
  angle: number;
};

type Projection = ReturnType<typeof gridProjection>;
export type WorkspaceItem = Marker | Component;
export const position = (item: WorkspaceItem) => ({ x: item.x, y: item.y, z: item.layer.z });

export class WorkspaceObjects {
  private items: WorkspaceItem[] = [];
  private readonly circuitId = crypto.randomUUID();
  private next = 1;
  private nextWire = 1;
  private wires: Wire[] = [];
  selected?: WorkspaceItem;

  constructor(private stack: LayerStack) {}

  get active() {
    return this.items.filter(item => item.layer === this.stack.active);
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
    const valid = (pin: Pin) => pin.part.layer === this.stack.active && this.items.includes(pin.part) &&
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
  }

  attached(item: WorkspaceItem) {
    return this.wires.filter(wire => wire.start.part === item || wire.end.part === item);
  }

  // Include hidden layers. Annotations and uncommitted previews stay out of circuit data.
  snapshot() {
    return {
      id: this.circuitId, schema_version: 1,
      layers: this.stack.layers.map(({ uuid, name, z }) => ({ id: uuid, name, z })),
      components: this.items.flatMap(item => item.type !== "marker" ? [componentRecord(item)] : []),
      junctions: [], wires: this.wires.map(wireRecord), vias: [], nets: [],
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

  syncLayers() {
    this.items = this.items.filter(item => this.stack.layers.includes(item.layer));
    this.wires = this.visibleWires(this.stack.layers);
    if (this.selected?.layer !== this.stack.active) this.selected = undefined;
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
      const d = item.type !== "marker" ? componentDistance(item, view, x, y) :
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
    if (item && item.type !== "marker" && item.type !== "ground") {
      const [dx, dy] = pinOffset(angle);
      if (Math.abs(point.x) + Math.abs(dx) > limit || Math.abs(point.y) + Math.abs(dy) > limit) {
        return "Both " + item.type + " terminals must fit inside the grid.";
      }
    }
    const occupied = this.at(point);
    if (occupied && occupied !== item) return occupied.name + " occupies this point. Choose another.";
    return "";
  }

  put(point: GridPoint | null, moving?: WorkspaceItem, pending?: Component) {
    const issue = this.problem(point, moving ?? pending);
    if (issue || !point) return issue;
    const { x, y } = point;
    if (moving) {
      moving.x = x;
      moving.y = y;
      this.selected = moving;
    } else {
      this.selected = pending ? { ...pending, x, y } :
        { type: "marker", name: "M" + this.next++, layer: this.stack.active, x, y, angle: 0 };
      this.items.push(this.selected);
    }
    return "";
  }

  remove() {
    this.wires = this.wires.filter(wire => wire.start.part !== this.selected && wire.end.part !== this.selected);
    this.items = this.items.filter(item => item !== this.selected);
    this.selected = undefined;
  }

  draw(svg: SVGSVGElement, view: Projection, visible: Layer[], preview?: GridPoint) {
    const ns = "http://www.w3.org/2000/svg";
    const active = this.stack.active;
    const context = this.items.filter(item => item.layer !== active && visible.includes(item.layer));
    const ordered = [...context, ...this.active.filter(item => item !== this.selected)];
    if (this.selected) ordered.push(this.selected);
    for (const item of ordered) {
      const selected = item === this.selected;
      const { x, y, z } = selected && preview ? preview : position(item);
      if (item.type !== "marker") {
        drawComponent(svg, view, item, { x, y, z }, item.layer !== active ? "context" : selected ? "selected" : "");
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
