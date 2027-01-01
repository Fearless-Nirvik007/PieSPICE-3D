import type { GridPoint, gridProjection } from "./coordinates";
import { pinOffset, resistanceLabel, type Resistor } from "./resistors";

type Projection = ReturnType<typeof gridProjection>;

function halfSpan(item: Resistor, view: Projection) {
  const [dx, dy] = pinOffset(item.angle);
  const center = view.project(0, 0);
  const end = view.project(dx, dy);
  return { x: end.x - center.x, y: end.y - center.y };
}

export function resistorDistance(item: Resistor, view: Projection, x: number, y: number) {
  const center = view.project(item.x, item.y);
  const span = halfSpan(item, view);
  const u = x - center.x;
  const v = y - center.y;
  const t = (u * span.x + v * span.y) / (span.x ** 2 + span.y ** 2 || 1);
  const along = Math.max(-1, Math.min(1, t));
  return Math.hypot(u - span.x * along, v - span.y * along);
}

export function drawResistor(svg: SVGSVGElement, view: Projection, item: Resistor, point: GridPoint,
  state: "" | "context" | "selected" | "pending" | "invalid") {
  const ns = "http://www.w3.org/2000/svg";
  const group = document.createElementNS(ns, "g");
  const center = view.project(point.x, point.y, point.z);
  const span = halfSpan(item, view);
  const size = Math.hypot(span.x, span.y);
  const vertical = Math.abs(span.y) > Math.abs(span.x);
  group.setAttribute("class", "resistor " + state);
  group.setAttribute("transform", "translate(" + center.x + " " + center.y + ")");
  group.dataset.id = item.id;
  const body = document.createElementNS(ns, "path");
  body.setAttribute("transform", "rotate(" + Math.atan2(span.y, span.x) * 180 / Math.PI + ")");
  // Leads follow the projected endpoints. Keep the zigzag readable as the camera zooms.
  const step = Math.min(8, size / 9);
  const h = Math.min(7, size / 3);
  const line = ["M", -size, 0, "H", -6 * step];
  for (let i = 0; i < 6; i++) line.push("L", (2 * i - 5) * step, i % 2 ? h : -h);
  line.push("L", 6 * step, 0, "H", size);
  body.setAttribute("d", line.join(" "));
  const outline = body.cloneNode() as SVGPathElement;
  outline.classList.add("outline");
  group.append(outline, body);

  function text(value: string, x: number, y: number) {
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", String(x));
    label.setAttribute("y", String(y));
    label.textContent = value;
    group.append(label);
    return label;
  }
  item.terminals.forEach((terminal, index) => {
    const sign = index === 0 ? -1 : 1;
    const x = sign * span.x;
    const y = sign * span.y;
    const pin = document.createElementNS(ns, "circle");
    pin.setAttribute("cx", String(x));
    pin.setAttribute("cy", String(y));
    pin.setAttribute("r", "3.5");
    pin.dataset.id = terminal.id;
    group.append(pin);
    if (state === "selected" && size > 12) text(terminal.name, vertical ? x - 12 : x, vertical ? y : y + 13);
  });
  const clearance = Math.min(55, Math.abs(vertical ? span.x : span.y)) + 18;
  const label = text(item.name + " · " + resistanceLabel(item.ohms), vertical ? clearance : 0, vertical ? 0 : -clearance);
  label.classList.add("value");
  if (vertical) label.style.textAnchor = "start";
  svg.append(group);
  return group;
}
