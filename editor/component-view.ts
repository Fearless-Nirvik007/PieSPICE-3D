import type { GridPoint, gridProjection } from "./coordinates";
import { pinOffset, componentLabel, type Component } from "./components";

type Projection = ReturnType<typeof gridProjection>;

function halfSpan(item: Component, view: Projection, sense = false) {
  const [dx, dy] = pinOffset((item.angle + (sense ? 90 : item.type === "ground" ? 270 : 0)) % 360);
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
  state: "" | "context" | "selected" | "pending" | "invalid", sources?: ReadonlyMap<string, string>) {
  const ns = "http://www.w3.org/2000/svg";
  const group = document.createElementNS(ns, "g");
  const center = view.project(point.x, point.y, point.z);
  const span = halfSpan(item, view);
  const size = Math.hypot(span.x, span.y);
  const vertical = Math.abs(span.y) > Math.abs(span.x);
  group.setAttribute("class", "component " + item.type + " " + state);
  group.setAttribute("transform", "translate(" + center.x + " " + center.y + ")");
  group.dataset.id = item.id;
  const controlled = "gain" in item;
  const voltage = item.type === "source" || item.type === "vcvs" || item.type === "ccvs";
  const current = item.type === "current" || item.type === "vccs" || item.type === "cccs";
  const transistor = "model" in item && item.type !== "diode";
  const sense = transistor || item.terminals.length === 4 ? halfSpan(item, view, true) : undefined;
  if (controlled) group.classList.add("controlled");
  if (voltage || current) group.classList.add("supply");
  if (sense && !transistor) {
    const leads = document.createElementNS(ns, "path");
    leads.setAttribute("d", ["M", -sense.x, -sense.y, "L", sense.x, sense.y].join(" "));
    leads.setAttribute("stroke-dasharray", "3 3");
    group.append(leads);
  }
  const body = document.createElementNS(ns, "path");
  body.setAttribute("transform", "rotate(" + Math.atan2(span.y, span.x) * 180 / Math.PI + ")");
  const radius = Math.min(16, Math.max(0, size - 5));
  if (item.type === "ground") {
    body.setAttribute("d", "M0 0H14M14-12V12M20-8V8M26-4V4");
  } else if (transistor && sense) {
    // Local X points towards the body and local Y towards the emitter/source.
    // The two projected axes need not be perpendicular in a 3D view.
    const sx = Math.max(size, 1e-6);
    const sy = Math.max(Math.hypot(sense.x, sense.y), 1e-6);
    const scale = Math.max(1e-6, Math.min(1, sx / 24, sy / 24));
    body.setAttribute("transform", ["matrix(", span.x / sx, span.y / sx, -sense.x / sy, -sense.y / sy,
      "0 0) scale(" + scale + ")"].join(" "));
    body.setAttribute("vector-effect", "non-scaling-stroke");
    const x = sx / scale, y = sy / scale;
    const leads = "M0 " + -y + "V-14M0 " + y + "V14M" + -x + " 0H-12";
    const bjt = "M-7 -12V12M-12 0H-7M0 -14L-7 -5M0 14L-7 5";
    const mos = "M-12 -12V12M-6 -17V-10M-6 -4V4M-6 10V17M0 -14H-6M0 14H-6M-6 0H" + x;
    body.setAttribute("d", leads + (item.type === "npn" ? bjt + "M-1 7L0 14L-7 12" :
      item.type === "pnp" ? bjt + "M0 7L-7 5L-6 12" :
      item.type === "nmos" ? mos + "M6 -4L0 0L6 4" : mos + "M0 -4L6 0L0 4"));
  } else if (item.type === "diode") {
    const r = Math.min(10, size / 2);
    body.setAttribute("d", ["M", -size, 0, "H", -r, "M", -r, -r, "V", r, "L", r, 0, "Z",
      "M", r, -r, "V", r, "M", r, 0, "H", size].join(" "));
  } else if (controlled) {
    body.setAttribute("d", ["M", -size, 0, "H", -radius, "L", 0, -radius, "L", radius, 0,
      "L", 0, radius, "L", -radius, 0, "M", radius, 0, "H", size].join(" "));
  } else if (voltage || current) {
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
  body.classList.add("body");
  group.append(outline, body);
  if (current && size > 1e-6) {
    const arrow = document.createElementNS(ns, "path");
    const r = Math.min(8, size / 2);
    arrow.setAttribute("d", ["M", -r, 0, "H", r, "M", 0, -r / 2, "L", r, 0, "L", 0, r / 2].join(" "));
    arrow.setAttribute("transform", body.getAttribute("transform")!);
    group.append(arrow);
  }

  function text(value: string, x: number, y: number) {
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", String(x));
    label.setAttribute("y", String(y));
    label.textContent = value;
    group.append(label);
    return label;
  }
  item.terminals.forEach((terminal, index) => {
    const sign = transistor ? (index === 0 || index === 3 ? 1 : -1) :
      item.type === "ground" ? 0 : index % 2 === 0 ? -1 : 1;
    const offset = (transistor ? index % 2 === 0 : index >= 2) ? sense! : span;
    const x = sign * offset.x;
    const y = sign * offset.y;
    const pin = document.createElementNS(ns, "circle");
    pin.setAttribute("cx", String(x));
    pin.setAttribute("cy", String(y));
    pin.setAttribute("r", "3.5");
    pin.dataset.id = terminal.id;
    pin.dataset.terminal = terminal.name;
    group.append(pin);
    if ("model" in item) {
      text(terminal.name, x - 11, y + 13);
    } else if (index >= 2) {
      text(terminal.name, x + 15, y + 4);
    } else if (voltage && size > 1e-6) {
      // Keep the signs upright when the symbol is rotated or viewed from below.
      const offset = (radius >= 12 ? radius / 2 : size + 11) / size;
      text(index === 0 ? "+" : "−", x * offset, y * offset).classList.add("polarity");
    } else if (item.type !== "ground" && state === "selected" && size > 12) {
      // Offset diagonally from the pin to leave both orthogonal approaches clear.
      text(terminal.name, x - 12, y + 13);
    }
  });
  const clearance = Math.min(55, Math.abs(vertical ? span.x : span.y)) + (voltage || current ? 27 : item.type === "resistor" ? 18 : 23);
  const control = sources && (item.type === "cccs" || item.type === "ccvs") ?
    " · I(" + (sources.get(item.controlId ?? "") ?? "?") + ")" : "";
  const caption = item.type === "ground" ? item.name : item.name + " · " + componentLabel(item) + control;
  const label = item.type === "ground" ? text(caption, 18, -16) :
    text(caption, sense ? 23 : vertical ? clearance : 0, sense ? -24 : vertical ? 0 : -clearance);
  label.classList.add("value");
  if (sense || vertical || item.type === "ground") label.style.textAnchor = "start";
  svg.append(group);
  return group;
}
