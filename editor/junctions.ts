import type { GridPoint, gridProjection } from "./coordinates";
import type { Layer } from "./layers";
import { pinPoint, routePoints, type Wire } from "./wires";

export class Junction {
  readonly type = "junction";
  readonly terminals;
  readonly angle = 0;
  x: number;
  y: number;

  constructor(readonly name: string, readonly layer: Layer, point: GridPoint,
    readonly id: string = crypto.randomUUID()) {
    this.terminals = [{ id, name: "J" }] as const;
    this.x = point.x;
    this.y = point.y;
  }

  record() {
    return { id: this.id, layer_id: this.layer.uuid, x: this.x, y: this.y };
  }
}

const same = (a: GridPoint, b: GridPoint) => a.x === b.x && a.y === b.y && a.z === b.z;

// Geometry is consulted only for an explicit Insert junction command. A wire passing
// through a pin, another wire or a previously placed junction never auto-connects.
export function cutAt(wire: Wire, point: GridPoint) {
  const path = routePoints(wire, pinPoint(wire.end));
  if (point.z !== path[0].z || same(path[0], point) || same(path.at(-1)!, point)) return;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if ((point.x - a.x) * (point.x - b.x) > 0 || (point.y - a.y) * (point.y - b.y) > 0) continue;
    const left = path.slice(0, i);
    const right = path.slice(i);
    if (!same(left.at(-1)!, point)) left.push(point);
    if (!same(right[0], point)) right.unshift(point);
    return { left, right };
  }
}

export function segment(points: GridPoint[]) {
  const steps = points.slice(1).map((point, i) => ({ point, xFirst: points[i].y === point.y }));
  return { bends: steps.slice(0, -1), xFirst: steps.at(-1)!.xFirst };
}

export function drawJunction(svg: SVGSVGElement, view: ReturnType<typeof gridProjection>,
  point: GridPoint, name: string, state: string, id?: string) {
  const ns = "http://www.w3.org/2000/svg";
  const p = view.project(point.x, point.y, point.z);
  const group = document.createElementNS(ns, "g");
  group.setAttribute("class", "junction " + state);
  const dot = document.createElementNS(ns, "circle");
  if (id) dot.dataset.id = id;
  dot.setAttribute("cx", String(p.x));
  dot.setAttribute("cy", String(p.y));
  dot.setAttribute("r", "5");
  const label = document.createElementNS(ns, "text");
  label.setAttribute("x", String(p.x + 13));
  label.setAttribute("y", String(p.y - 13));
  label.textContent = name;
  group.append(dot, label);
  svg.append(group);
  return group;
}
