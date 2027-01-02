import type { ParameterRun, ReadingFrame } from "./operating-point";
import { measurement } from "./readings";

type Mode = "voltage" | "current";
const zero = [175, 190, 208];
const negative = [[75, 234, 224], [71, 161, 255]];
const positive = [[255, 216, 101], [255, 113, 71]];
const rgb = (channels: number[]) => "rgb(" + channels.join(", ") + ")";

// Compute once for the entire checked batch. Zoom, layer selection and sample
// changes must never give the same electrical value a different color.
function heatLimits(runs: ParameterRun[]) {
  let voltage = 0, current = 0;
  for (const run of runs) for (const point of run.points) {
    for (const row of point.rows) {
      if (row.name.startsWith("v(")) voltage = Math.max(voltage, Math.abs(row.value));
    }
    for (const device of point.devices) current = Math.max(current, Math.abs(device.current_a));
  }
  return { voltage, current };
}

function heatColor(value: number, peak: number) {
  const [middle, end] = value < 0 ? negative : positive;
  const fraction = peak ? Math.min(1, Math.abs(value) / peak) : 0;
  const [from, to, t] = fraction < .5 ? [zero, middle, fraction * 2] : [middle, end, fraction * 2 - 1];
  return rgb(from.map((channel, i) => Math.round(channel + (to[i] - channel) * t)));
}

function tint(element: SVGElement, value: number, peak: number) {
  element.dataset.heat = String(value);
  element.style.setProperty("--heat", heatColor(value, peak));
}

// Use one long visible wire segment per node. Labels are annotations only.
// Segment crossings and screen positions never determine electrical identity.
function voltageLabels(svg: SVGSVGElement) {
  type Anchor = { x: number; y: number; length: number; wire: SVGGElement };
  const anchors = new Map<string, Anchor>();
  for (const wire of svg.querySelectorAll<SVGGElement>(".wire[data-node]")) {
    const points = wire.querySelector("polyline")!.points;
    const key = wire.dataset.node!;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      const length = Math.hypot(a.x - b.x, a.y - b.y);
      if (length > (anchors.get(key)?.length ?? 4)) {
        const short = length < 55;
        const vertical = Math.abs(a.y - b.y) > Math.abs(a.x - b.x);
        anchors.set(key, { x: short && vertical ? x + 36 : x, y: short && !vertical ? y - 14 : y, length, wire });
      }
    }
  }
  const used: Anchor[] = [];
  for (const anchor of anchors.values()) {
    const { x, y, wire } = anchor;
    if (used.some(p => Math.abs(x - p.x) < 84 && Math.abs(y - p.y) < 20)) continue;
    used.push(anchor);
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", String(x));
    text.setAttribute("y", String(y));
    text.textContent = measurement(Number(wire.dataset.heat), "V");
    wire.append(text);
  }
}

export function installHeatmap(redraw: () => void) {
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
  const toggle = button("heatmap");
  const bar = document.getElementById("heatmap-bar")!;
  const ticks = document.getElementById("heatmap-ticks")!;
  const ramp = document.getElementById("heatmap-ramp")!;
  const note = document.getElementById("heatmap-note")!;
  const caption = document.getElementById("heatmap-caption")!;
  let mode: Mode = "voltage";
  let frame: ReadingFrame | undefined;
  let limits = { voltage: 0, current: 0 };
  let currents = new Map<string, number>();

  function refresh() {
    toggle.setAttribute("aria-pressed", String(!bar.hidden));
    if (!bar.hidden && frame) {
      const ac = !!frame.point.phases;
      const peak = limits[mode];
      const volts = mode === "voltage";
      const unit = volts ? "V" : "A";
      currents = new Map(frame.point.devices.map(d => [d.id, d.current_a]));
      caption.textContent = frame.caption;
      note.title = volts ? "Node voltage relative to ground. Dashed conductors have no result." :
        "See Devices for the current direction. Ideal wires and vias have no individual current result.";
      note.textContent = (ac ? "AC magnitude" : "Signed") + (volts ? " · vs ground" : " · device current") +
        (peak ? " · full range" : " · all zero");
      const stops = peak ? ac ? [0, peak] : [-peak, 0, peak] : [0];
      const colors = ac ? [zero, ...positive] : [negative[1], negative[0], zero, ...positive];
      ramp.style.background = peak ? "linear-gradient(to right in srgb, " + colors.map(rgb).join(", ") + ")" : rgb(zero);
      ticks.replaceChildren(...stops.map(value => {
        const label = document.createElement("span");
        label.textContent = measurement(value, unit);
        label.title = value + " " + unit;
        return label;
      }));
    }
    redraw();
  }

  function update(next?: ReadingFrame) {
    if (next && next.runs !== frame?.runs) limits = heatLimits(next.runs);
    frame = next;
    toggle.disabled = !frame;
    toggle.title = frame ? "Show voltage or current on the circuit" : "Run an analysis first";
    if (!frame) {
      currents.clear();
      ticks.replaceChildren();
      caption.textContent = note.textContent = ramp.style.background = "";
    }
    if (bar.hidden) return;
    if (!frame) bar.hidden = true;
    refresh();
  }

  function paint(svg: SVGSVGElement) {
    delete svg.dataset.heatmap;
    if (!frame || bar.hidden) return;
    svg.dataset.heatmap = mode;
    // Use compact captions so static parameters cannot be mistaken for readings.
    for (const label of svg.querySelectorAll(".via text, .component text.value")) {
      label.textContent = label.textContent!.split(" · ")[0];
    }
    if (mode === "current") {
      for (const part of svg.querySelectorAll<SVGGElement>(".component[data-id]")) {
        const amps = currents.get(part.dataset.id!);
        if (amps === undefined) continue;
        tint(part, amps, limits.current);
        const label = part.querySelector("text.value")!;
        label.textContent += " · " + measurement(amps, "A");
      }
      return;
    }
    const { voltages, readings } = frame.point;
    const targets = ".component circle[data-id], .wire[data-id], .via[data-id], .landing[data-id], .junction circle[data-id]";
    for (const target of svg.querySelectorAll<SVGElement>(targets)) {
      const key = voltages[target.dataset.id!];
      if (!key) {
        target.classList.add("unsolved");
        continue;
      }
      target.dataset.node = key;
      tint(target, key === "0" ? 0 : readings[key], limits.voltage);
    }
    voltageLabels(svg);
  }

  const command = { label: "Heatmap", disabled: () => !frame, run() {
    if (!frame) return;
    bar.hidden = !bar.hidden;
    refresh();
  } };
  toggle.onclick = command.run;
  button("heatmap-close").onclick = () => {
    command.run();
    toggle.focus({ preventScroll: true });
  };
  for (const quantity of ["voltage", "current"] as const) {
    button("heatmap-" + quantity).onclick = () => {
      mode = quantity;
      button("heatmap-voltage").setAttribute("aria-pressed", String(mode === "voltage"));
      button("heatmap-current").setAttribute("aria-pressed", String(mode === "current"));
      refresh();
    };
  }
  return { update, paint, command };
}
