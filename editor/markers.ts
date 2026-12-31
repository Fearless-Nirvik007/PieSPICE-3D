import { limit, type GridPoint, type gridProjection } from "./coordinates";
import type { Layer, LayerStack } from "./layers";

// Session annotations. Layer membership is independent of names and display heights.
export type Marker = {
  readonly name: string;
  readonly layer: Layer;
  x: number;
  y: number;
  angle: number;
};

type Projection = ReturnType<typeof gridProjection>;
export const position = (item: Marker) => ({ x: item.x, y: item.y, z: item.layer.z });

export class Markers {
  private items: Marker[] = [];
  private next = 1;
  selected?: Marker;

  constructor(private stack: LayerStack) {}

  get active() {
    return this.items.filter(item => item.layer === this.stack.active);
  }

  syncLayers() {
    this.items = this.items.filter(item => this.stack.layers.includes(item.layer));
    if (this.selected?.layer !== this.stack.active) this.selected = undefined;
  }

  at(point: GridPoint) {
    return this.active.find(item => item.x === point.x && item.y === point.y);
  }

  // Pick the nearest center in screen pixels, even at oblique viewing angles.
  hit(view: Projection, x: number, y: number) {
    if (view.edgeOn) return;
    let nearest: Marker | undefined;
    let distance = 12;
    for (const item of this.active) {
      const center = view.project(item.x, item.y);
      const d = Math.hypot(center.x - x, center.y - y);
      if (d <= distance) {
        distance = d;
        nearest = item;
      }
    }
    return nearest;
  }

  put(point: GridPoint | null, moving?: Marker) {
    const layer = this.stack.active;
    if (!point || point.z !== layer.z || Math.max(Math.abs(point.x), Math.abs(point.y)) > limit ||
        !Number.isInteger(point.x) || !Number.isInteger(point.y)) return "Choose a point inside the grid.";
    if (moving && moving.layer !== layer) return "Select a marker on this layer.";
    const occupied = this.at(point);
    if (occupied && occupied !== moving) return occupied.name + " occupies this point. Choose another.";
    const { x, y } = point;
    if (moving) {
      moving.x = x;
      moving.y = y;
      this.selected = moving;
    } else {
      this.selected = { name: "M" + this.next++, layer, x, y, angle: 0 };
      this.items.push(this.selected);
    }
    return "";
  }

  remove() {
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
