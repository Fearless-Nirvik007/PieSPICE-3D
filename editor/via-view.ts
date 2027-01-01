import type { GridPoint, gridProjection } from "./coordinates";
import type { Layer } from "./layers";
import type { Via, ViaContact } from "./vias";

const ns = "http://www.w3.org/2000/svg";

// In this orthographic camera a column projects vertically. Only an active landing
// permits selection, even if the shaft passes through the current plane.
export function pickColumn(view: ReturnType<typeof gridProjection>, contacts: ViaContact[],
  visible: Layer[], pointer: { x: number; y: number }) {
  if (visible.length < 2 || view.edgeOn) return;
  let best: ViaContact | undefined;
  let distance = 7;
  for (const contact of contacts) {
    const pads = contact.via.contacts.filter(c => visible.includes(c.layer));
    if (pads.length < 2) continue;
    const start = view.project(contact.x, contact.y, pads[0].layer.z);
    const end = view.project(contact.x, contact.y, pads.at(-1)!.layer.z);
    const dx = Math.abs(start.x - pointer.x);
    if (dx < distance && pointer.y >= Math.min(start.y, end.y) && pointer.y <= Math.max(start.y, end.y)) {
      best = contact;
      distance = dx;
    }
  }
  return best;
}

export function drawVia(svg: SVGSVGElement, view: ReturnType<typeof gridProjection>, via: Via,
  visible: readonly Layer[], active: Layer, state: "" | "selected" | "pending" | "invalid",
  location: Pick<GridPoint, "x" | "y"> = via) {
  const group = document.createElementNS(ns, "g");
  group.setAttribute("class", "via " + state);
  group.dataset.id = via.id;
  const pads = via.contacts.filter(c => visible.includes(c.layer)).map(contact =>
    ({ contact, ...view.project(location.x, location.y, contact.layer.z) }));
  if (!pads.length) return group;
  const here = pads.find(p => p.contact.layer === active);
  if (!here) group.classList.add("context");
  if (pads.length > 1) {
    const bottom = pads[0];
    const top = pads.at(-1)!;
    const line = document.createElementNS(ns, "path");
    line.setAttribute("d", "M" + bottom.x + " " + bottom.y + "L" + top.x + " " + top.y);
    const outline = line.cloneNode() as SVGPathElement;
    outline.classList.add("outline");
    group.append(outline, line);
  }
  // Draw the active pad last so it stays identifiable in a top-down projection.
  for (const pad of [...pads.filter(p => p !== here), ...(here ? [here] : [])]) {
    const { contact, x, y } = pad;
    const circle = document.createElementNS(ns, "circle");
    circle.dataset.id = contact.id;
    circle.dataset.layer = String(contact.layer.id);
    circle.setAttribute("class", pad === here ? "landing active" : "landing");
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
    circle.setAttribute("r", pad === here ? "7" : "5");
    group.append(circle);
  }
  if (here) {
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", String(here.x + 12));
    label.setAttribute("y", String(here.y - 13));
    label.textContent = via.name + " · " + (via.contacts.length <= 4 ? via.label : via.contacts.length + " layers");
    group.append(label);
  }
  svg.append(group);
  return group;
}
