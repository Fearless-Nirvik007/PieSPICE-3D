import type { gridProjection } from "./coordinates";
import type { WorkspaceObjects } from "./objects";
import { currentDirection, phaseLabel, measurement, type CheckedDC } from "./operating-point";
import { pinLabel, pinPoint, terminal } from "./wires";
import { wireDistance } from "./wire-view";
import { componentDistance } from "./component-view";

type Projection = ReturnType<typeof gridProjection>;
type Point = { x: number; y: number };

export function installProbes(items: WorkspaceObjects, redraw: () => void, toggle: (active: boolean, focus: boolean) => void) {
  const button = document.querySelector<HTMLButtonElement>("#probe")!;
  const bar = document.getElementById("probe-bar")!;
  const target = document.querySelector<HTMLSelectElement>("#probe-target")!;
  const reading = document.getElementById("probe-reading")!;
  let result: CheckedDC | undefined;

  function update(data?: CheckedDC) {
    result = data;
    button.disabled = !data;
    button.title = data ? "Probe voltage or current (P)" : "Run an analysis first";
    if (!bar.hidden && data) show(target.value);
    else if (!bar.hidden) toggle(false, false);
  }

  const command = { label: "Probe", key: "P", disabled: () => !result, run() {
    if (result) toggle(!!bar.hidden, true);
  } };
  button.onclick = command.run;
  document.getElementById("probe-done")!.onclick = () => toggle(false, true);
  target.onchange = () => show(target.value);
  target.onkeydown = event => {
    if (event.key === "Escape") toggle(false, true);
  };

  function activate(active: boolean, layer: number) {
    bar.hidden = !active;
    button.setAttribute("aria-pressed", String(active));
    reading.replaceChildren();
    target.replaceChildren();
    if (!active) return;
    target.add(new Option("L" + layer + " · Pick a target", ""));
    for (const pin of items.pins) target.add(new Option("V · " + pinLabel(pin), terminal(pin).id));
    for (const wire of items.activeWires) target.add(new Option("V · " + wire.name, wire.id));
    for (const part of items.active) {
      if ("terminals" in part && part.terminals.length >= 2) target.add(new Option("I · " + part.name, part.id));
    }
    if (target.length === 1) reading.textContent = "No electrical targets on this layer";
  }

  function show(id: string, message = "") {
    if (!result) return;
    target.value = id;
    const device = result.devices.find(part => part.id === id);
    const key = result.voltages[id];
    if (device || key) {
      const value = document.createElement("strong");
      if (device) {
        value.textContent = measurement(device.current_a, "A") +
          (result.phases ? " " + phaseLabel(result.phases.devices[device.id].i) : "");
        reading.replaceChildren(value, " " + currentDirection(device.kind, result.transient, !!result.phases));
      } else {
        value.textContent = measurement(key === "0" ? 0 : result.readings[key], "V") +
          (result.phases ? " " + phaseLabel(result.phases.vectors[key] ?? null) : "");
        reading.replaceChildren(value, key === "0" ? " Ground (0)" : " " + key.toUpperCase() + " · vs ground");
      }
    } else reading.textContent = id ? "No voltage · Unsolved conductor" : message;
    redraw();
  }

  function pick(view: Projection, p: Point, touch = false) {
    if (!result || view.edgeOn) return;
    const hits: { id: string; distance: number }[] = [];
    const radius = touch ? 18 : 10;
    for (const pin of items.pins) {
      const point = pinPoint(pin);
      const center = view.project(point.x, point.y);
      const d = Math.hypot(center.x - p.x, center.y - p.y);
      if (d <= radius) hits.push({ id: terminal(pin).id, distance: d });
    }
    for (const part of items.active) {
      if (part.type === "marker" || part.type === "junction" || part.type === "via") continue;
      const center = view.project(part.x, part.y);
      const d = part.type === "ground" ? componentDistance(part, view, p.x, p.y) :
        Math.hypot(center.x - p.x, center.y - p.y);
      if (d <= Math.max(16, radius)) {
        hits.push({ id: part.type === "ground" ? part.terminals[0].id : part.id, distance: d });
      }
    }
    for (const wire of items.activeWires) {
      const d = wireDistance(view, wire, p);
      if (d <= radius) hits.push({ id: wire.id, distance: d });
    }
    // A visual crossing is not a connection. Only collapse ties on the same verified node.
    const best = hits.reduce<typeof hits[number] | undefined>((nearest, hit) =>
      !nearest || hit.distance < nearest.distance ? hit : nearest, undefined);
    if (!best) return show("");
    const { voltages } = result;
    const key = voltages[best.id];
    const tied = hits.filter(hit => hit.distance <= best.distance + 1);
    if (tied.length > 1 && (!key || tied.some(hit => voltages[hit.id] !== key))) {
      const ids = new Set(tied.map(hit => hit.id));
      const names = [...target.options].filter(option => ids.has(option.value)).map(option => option.text);
      show("", "Choose " + names.slice(0, 3).join(" / ") + (names.length > 3 ? " …" : ""));
      target.focus({ preventScroll: true });
      return;
    }
    // Prefer the pin over its attached wire when pointer coordinates round to a pixel.
    show(tied[0].id);
  }

  function paint(svg: SVGSVGElement) {
    if (!target.value) return;
    svg.querySelector('[data-id="' + CSS.escape(target.value) + '"]')?.classList.add("probed");
  }

  return { command, update, activate, pick, paint };
}
