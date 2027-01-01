import type { GridPoint, gridProjection } from "./coordinates";
import { pinPoint, routePoints, terminal, type Pin, type Wire } from "./wires";
import type { WorkspaceItem } from "./objects";

type Projection = ReturnType<typeof gridProjection>;
type Screen = { x: number; y: number };
const ns = "http://www.w3.org/2000/svg";

export function pinsAt(pins: Pin[], point: GridPoint) {
  return pins.filter(pin => {
    const p = pinPoint(pin);
    return p.x === point.x && p.y === point.y && p.z === point.z;
  });
}

// Give small pin circles a usable target on oblique views and touchscreens.
export function snapPin(view: Projection, pins: Pin[], x: number, y: number, radius: number) {
  if (view.edgeOn) return null;
  let nearest: GridPoint | null = null;
  for (const pin of pins) {
    const point = pinPoint(pin);
    const p = view.project(point.x, point.y);
    const distance = Math.hypot(x - p.x, y - p.y);
    if (distance < radius) {
      nearest = point;
      radius = distance;
    }
  }
  return nearest;
}

function project(view: Projection, points: GridPoint[]) {
  return points.map(p => view.project(p.x, p.y, p.z));
}

function distance(p: Screen, a: Screen, b: Screen) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const f = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - a.x - f * dx, p.y - a.y - f * dy);
}

export function wireDistance(view: Projection, wire: Wire, p: Screen) {
  const path = project(view, routePoints(wire, pinPoint(wire.end)));
  let nearest = Infinity;
  for (let i = 1; i < path.length; i++) {
    nearest = Math.min(nearest, distance(p, path[i - 1], path[i]));
  }
  return nearest;
}

export function hitWire(view: Projection, wires: Wire[], p: Screen) {
  if (view.edgeOn) return;
  let nearest: Wire | undefined;
  let radius = 8;
  for (const wire of wires) {
    const d = wireDistance(view, wire, p);
    if (d <= radius) {
      radius = d;
      nearest = wire;
    }
  }
  return nearest;
}

function trace(svg: SVGSVGElement, points: Screen[], state: string) {
  const group = document.createElementNS(ns, "g");
  group.setAttribute("class", state);
  const line = document.createElementNS(ns, "polyline");
  line.setAttribute("points", points.map(p => p.x + "," + p.y).join(" "));
  const outline = line.cloneNode() as SVGPolylineElement;
  outline.classList.add("outline");
  group.append(outline, line);
  svg.append(group);
  return group;
}

function ring(group: SVGGElement, p: Screen, radius: number) {
  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx", String(p.x));
  circle.setAttribute("cy", String(p.y));
  circle.setAttribute("r", String(radius));
  group.append(circle);
}

export function drawWire(svg: SVGSVGElement, view: Projection, wire: Wire,
  state: "" | "context" | "selected", moving?: WorkspaceItem, preview?: GridPoint) {
  const point = (pin: Pin) => {
    const follows = pin.part === moving || (moving?.type === "via" && pin.part.type === "via" &&
      moving.via === pin.part.via);
    return pinPoint(pin, follows ? preview : undefined);
  };
  const path = project(view, routePoints(wire, point(wire.end), point(wire.start)));
  const group = trace(svg, path, "wire " + state);
  group.dataset.id = wire.id;
  group.dataset.start = terminal(wire.start).id;
  group.dataset.end = terminal(wire.end).id;
  // Also mark a wire whose endpoints coincide after a move.
  if (state === "selected" || path.every(p => Math.hypot(p.x - path[0].x, p.y - path[0].y) < 1)) {
    ring(group, path[0], 8);
    ring(group, path.at(-1)!, 8);
  }
}

export function drawRoute(svg: SVGSVGElement, view: Projection, points: GridPoint[], onPin: boolean) {
  const path = project(view, points);
  const group = trace(svg, path, "wire-preview");
  if (path.length > 1) ring(group, path[0], 7);
  if (onPin) ring(group, path.at(-1)!, 10);
  return group;
}
