import type { GridPoint, gridProjection } from "./coordinates";
import { pinOffset, componentLabel, type Component } from "./components";

type Projection = ReturnType<typeof gridProjection>;

function halfSpan(item: Component, view: Projection) {
  const [dx, dy] = pinOffset(item.type === "ground" ? (item.angle + 270) % 360 : item.angle);
  const center = view.project(0, 0);
  const end = view.project(dx, dy);
  const x = end.x - center.x;
  const y = end.y - center.y;
  if (item.type !== "ground") return { x, y };
  // The ground symbol extends from its only pin. Its bars are a display glyph.
  const length = Math.hypot(x, y);
  return length < 1e-6 ? { x: 0, y: 26 } : { x: 26 * x / length, y: 26 * y / length };
}

export function componentDistance(item: Component, view: Projection, x: number, y: number) {
  const center = view.project(item.x, item.y);
  const span = halfSpan(item, view);
  const u = x - center.x;
  const v = y - center.y;
  const t = (u * span.x + v * span.y) / (span.x ** 2 + span.y ** 2 || 1);
  const along = Math.max(item.type === "ground" ? 0 : -1, Math.min(1, t));
  return Math.hypot(u - span.x * along, v - span.y * along);
}

export function drawComponent(svg: SVGSVGElement, view: Projection, item: Component, point: GridPoint,
  state: "" | "context" | "selected" | "pending" | "invalid") {
  const ns = "http://www.w3.org/2000/svg";
  const group = document.createElementNS(ns, "g");
  const center = view.project(point.x, point.y, point.z);
  const span = halfSpan(item, view);
  const size = Math.hypot(span.x, span.y);
  const vertical = Math.abs(span.y) > Math.abs(span.x);
  group.setAttribute("class", "component " + item.type + " " + state);
  group.setAttribute("transform", "translate(" + center.x + " " + center.y + ")");
  group.dataset.id = item.id;
  const body = document.createElementNS(ns, "path");
  body.setAttribute("transform", "rotate(" + Math.atan2(span.y, span.x) * 180 / Math.PI + ")");
  const radius = Math.min(16, Math.max(0, size - 5));
  if (item.type === "ground") {
    body.setAttribute("d", "M0 0H14M14-12V12M20-8V8M26-4V4");
  } else if (item.type === "source") {
    const arc = "a" + radius + " " + radius + " 0 1 0 ";
    body.setAttribute("d", ["M", -size, 0, "H", -radius, arc, 2 * radius, 0,
      arc, -2 * radius, 0, "M", radius, 0, "H", size].join(" "));
  } else if (item.type === "capacitor") {
    const gap = Math.min(5, size / 5);
    const height = Math.min(13, size / 2);
    body.setAttribute("d", ["M", -size, 0, "H", -gap, "M", -gap, -height, "V", height,
      "M", gap, -height, "V", height, "M", gap, 0, "H", size].join(" "));
  } else if (item.type === "inductor") {
    const r = Math.min(7, size / 6);
    const line = ["M", -size, 0, "H", -4 * r];
    for (let i = 0; i < 4; i++) line.push("a", r, 1.5 * r, 0, 0, 1, 2 * r, 0);
    line.push("H", size);
    body.setAttribute("d", line.join(" "));
  } else {
    // Leads follow the projected endpoints. Keep the zigzag readable as the camera zooms.
    const step = Math.min(8, size / 9);
    const h = Math.min(7, size / 3);
    const line = ["M", -size, 0, "H", -6 * step];
    for (let i = 0; i < 6; i++) line.push("L", (2 * i - 5) * step, i % 2 ? h : -h);
    line.push("L", 6 * step, 0, "H", size);
    body.setAttribute("d", line.join(" "));
  }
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
    const sign = item.type === "ground" ? 0 : index === 0 ? -1 : 1;
    const x = sign * span.x;
    const y = sign * span.y;
    const pin = document.createElementNS(ns, "circle");
    pin.setAttribute("cx", String(x));
    pin.setAttribute("cy", String(y));
    pin.setAttribute("r", "3.5");
    pin.dataset.id = terminal.id;
    pin.dataset.terminal = terminal.name;
    group.append(pin);
    if (item.type === "source" && size > 1e-6) {
      // Keep the signs upright when the symbol is rotated or viewed from below.
      const offset = (radius >= 12 ? radius / 2 : size + 11) / size;
      text(index === 0 ? "+" : "−", x * offset, y * offset).classList.add("polarity");
    } else if (item.type !== "ground" && item.type !== "source" && state === "selected" && size > 12) {
      // Offset diagonally from the pin to leave both orthogonal approaches clear.
      text(terminal.name, x - 12, y + 13);
    }
  });
  const clearance = Math.min(55, Math.abs(vertical ? span.x : span.y)) + (item.type === "source" ? 27 : item.type === "resistor" ? 18 : 23);
  const caption = item.type === "ground" ? item.name : item.name + " · " + componentLabel(item);
  const label = item.type === "ground" ? text(caption, 18, -16) :
    text(caption, vertical ? clearance : 0, vertical ? 0 : -clearance);
  label.classList.add("value");
  if (vertical || item.type === "ground") label.style.textAnchor = "start";
  svg.append(group);
  return group;
}
