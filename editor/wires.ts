import type { GridPoint } from "./coordinates";
import type { Junction } from "./junctions";
import type { ViaContact } from "./vias";
import { pinOffset, transistorOffset, type Component } from "./components";

// A pin belongs to a committed component. Coordinates are only for drawing and picking.
export type Pin = { part: Component | ViaContact | Junction; index: number };
export type Bend = { point: GridPoint; xFirst: boolean };
export type Route = { start: Pin; bends: Bend[]; xFirst: boolean };
export type Wire = Route & { id: string; name: string; end: Pin };

export const terminal = ({ part, index }: Pin) => part.terminals[index];
export const pinLabel = (pin: Pin) => pin.part.type === "junction" ? pin.part.name : pin.part.name + "." + terminal(pin).name;
export const wireLabel = (wire: Wire) => pinLabel(wire.start) + " ↔ " + pinLabel(wire.end);

export function pinPoint({ part, index }: Pin, at: Pick<GridPoint, "x" | "y"> = part): GridPoint {
  if ("model" in part && part.type !== "diode") {
    const [dx, dy] = transistorOffset(part.angle, index);
    return { x: at.x + dx, y: at.y + dy, z: part.layer.z };
  }
  const [dx, dy] = pinOffset(index < 2 ? part.angle : (part.angle + 90) % 360);
  const sign = part.type === "junction" || part.type === "ground" || part.type === "via" ? 0 : index % 2 === 0 ? -1 : 1;
  return { x: at.x + sign * dx, y: at.y + sign * dy, z: part.layer.z };
}

export function wireRecord(wire: Wire) {
  return { id: wire.id, start_id: terminal(wire.start).id, end_id: terminal(wire.end).id };
}

// Waypoints constrain the drawing only. Each leg is orthogonal in layer coordinates.
export function routePoints(route: Route, end: GridPoint, start = pinPoint(route.start)) {
  const points = [start];
  for (const { point, xFirst } of [...route.bends, { point: end, xFirst: route.xFirst }]) {
    const last = points.at(-1)!;
    if (last.x !== point.x && last.y !== point.y) {
      points.push(xFirst ? { ...last, x: point.x } : { ...last, y: point.y });
    }
    points.push(point);
  }
  return points;
}
