import type { Spectrum } from "./ac";
import type { Grid } from "./dc-sweep";
import type { Timeline } from "./transient";
import type { Steps } from "./parameters";
import type { CheckedDC, ParameterRun } from "./operating-point";
import { renderIcons } from "./icons";
import { measurement, voltageGain } from "./readings";
import { drawPlot } from "./wave-plot";

type Series = Grid | Timeline | Spectrum | Steps;
type Signal = { name: string; device: number; node?: string };

function signalOptions(first: CheckedDC) {
  const signals = new Map<string, Signal>();
  first.devices.forEach((part, device) => signals.set(part.id, { name: part.reference, device }));
  for (const row of first.rows) {
    if (row.name.startsWith("v(")) {
      signals.set(row.name, { name: row.name.toUpperCase() + " · " + row.pins.join(", "), device: -1, node: row.name });
    }
  }
  return signals;
}

function series(points: CheckedDC[], signal: Signal, mode: string, drive: number) {
  const current = mode.startsWith("i"), phase = mode.endsWith("phase");
  const unit = phase ? "°" : mode === "gain" ? "dB" : current ? "A" : "V";
  const name = signal.node?.toUpperCase() ?? (current ? "I" : "V") + "(" + signal.name + ")";
  const values = points.map(p => {
    const part = p.devices[signal.device];
    if (phase) {
      if (signal.node) return p.phases!.vectors[signal.node];
      const angle = p.phases!.devices[part.id];
      return current ? angle.i : angle.v;
    }
    if (current) return part.current_a;
    const voltage = signal.node ? p.readings[signal.node] : part.voltage_v;
    if (mode === "gain") return voltage === 0 ? null : voltageGain(voltage, drive);
    return voltage;
  });
  return { name, unit, values };
}

function format(value: number | null, unit: string) {
  if (value === null) return unit === "°" ? "—" : "−∞ dB";
  if (unit === "°") return Number(value.toFixed(5)) + "°";
  if (unit === "dB") return Number(value.toFixed(6)) + " dB";
  return measurement(value, unit);
}

export function waveforms(points: CheckedDC[], grid: Series, tools: HTMLElement, device: HTMLSelectElement,
  select: (index: number) => void, runs?: ParameterRun[], selected = 0) {
  const host = document.createElement("div");
  host.className = "wave-host";
  host.hidden = true;
  const panel = document.createElement("div");
  panel.className = "wave-panel";
  const dialog = document.createElement("dialog");
  dialog.className = "wave-dialog";
  dialog.setAttribute("aria-label", "Expanded waveforms");
  host.append(panel, dialog);
  const actions = document.createElement("div");
  actions.className = "wave-actions";
  const settings = document.createElement("div");
  settings.className = "wave-settings";
  const legend = document.createElement("div");
  legend.className = "wave-legend";
  const toolsHome = document.createElement("div");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("wave-chart");
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("role", "slider");
  svg.setAttribute("aria-label", "Waveform cursor");
  svg.setAttribute("aria-valuemin", "1");
  svg.setAttribute("aria-valuemax", String(points.length));
  const controls = document.createElement("div");
  controls.className = "wave-controls";
  const status = document.createElement("div");
  status.className = "wave-status";
  const hint = document.createElement("span");
  hint.textContent = "Drag or use ← → to inspect";
  const range = document.createElement("span");
  const title = document.createElement("div");
  title.className = "wave-title";
  title.textContent = "Waveforms  ·  " + grid.command + (runs ? "  ·  " + runs[selected].label : "");
  const summary = document.createElement("div");
  summary.className = "wave-summary";
  summary.append(legend, actions);
  controls.append(toolsHome, settings);
  status.append(range, hint);
  panel.append(title, controls, summary, svg, status);

  const ac = grid.kind === "ac";
  const base = ac && grid.spec.scale !== "lin" ? grid.spec.scale === "dec" ? 10 : 2 : undefined;
  const axis = { samples: points.map(p => p.bias!), unit: grid.unit, base };
  const name = ac ? "Frequency" + (base ? " · log" : "") : grid.kind === "tran" ? "Time" :
    grid.kind === "step" ? grid.reference : grid.reference + " bias";
  const signals = signalOptions(points[0]);
  function menu(label: string) {
    const el = document.createElement("select");
    el.setAttribute("aria-label", label);
    settings.append(el);
    return el;
  }
  const mode = menu("Waveform quantity");
  mode.add(new Option(ac ? "Voltage magnitude" : "Voltage", "v"));
  mode.add(new Option(ac ? "Current magnitude" : "Current", "i"));
  if (ac) {
    if (grid.reference[0].toUpperCase() === "V") mode.add(new Option("Voltage gain (dB)", "gain"));
    mode.add(new Option("Voltage phase", "v-phase"));
    mode.add(new Option("Current phase", "i-phase"));
  }
  const primary = menu("Primary trace"), compare = menu("Compare trace");
  function refreshOptions() {
    const current = mode.value.startsWith("i");
    const previous = primary.value, other = compare.value;
    primary.replaceChildren();
    compare.replaceChildren(new Option("Compare with…", ""));
    for (const [key, signal] of signals) {
      if (current && signal.node) continue;
      const label = signal.node ? signal.name : signal.name + (current ? " · current" : " · voltage");
      primary.add(new Option(label, key));
      compare.add(new Option(label, key));
    }
    runs?.forEach((r, i) => {
      if (i !== selected) compare.add(new Option("Same signal · " + r.label, "case:" + i));
    });
    primary.value = previous;
    if (!primary.value) primary.value = device.value;
    compare.value = other;
    refreshTraces();
  }

  type Trace = ReturnType<typeof series> & { overlay?: { samples: number[]; indices: number[] } };
  let traces: Trace[] = [];
  let cursor = 0, start = 0, end = points.length - 1;
  let anchor: number | undefined;
  let graph: ReturnType<typeof drawPlot>;
  function refreshTraces() {
    if (!compare.value || compare.value === primary.value) compare.value = "";
    for (const option of compare.options) option.disabled = option.value === primary.value;
    if (!signals.get(primary.value)!.node) device.value = primary.value;
    const signal = signals.get(primary.value)!;
    const drive = ac ? grid.spec.magnitude : 1;
    traces = [series(points, signal, mode.value, drive)];
    if (runs && compare.value.startsWith("case:")) {
      const other = runs[Number(compare.value.slice(5))];
      const trace = series(other.points, signal, mode.value, drive);
      const samples = other.points.map(p => p.bias!);
      // A transient sweep may produce different sample times for every value.
      const lookup = new Map(samples.map((t, i) => [t, i]));
      const indices = axis.samples.map(t => lookup.get(t) ?? -1);
      traces[0].name += " · " + runs[selected].label;
      traces.push({ ...trace, name: trace.name + " · " + other.label, overlay: { samples, indices } });
    } else if (compare.value) {
      traces.push(series(points, signals.get(compare.value)!, mode.value, drive));
    }
    redraw();
  }
  mode.onchange = refreshOptions;
  primary.onchange = compare.onchange = refreshTraces;

  function button(label: string, icon: string, action: () => void) {
    const b = document.createElement("button");
    b.setAttribute("aria-label", label);
    b.title = label;
    if (icon) b.dataset.icon = icon;
    b.onclick = action;
    actions.append(b);
    return b;
  }
  const pin = button("Set reference", "", () => {
    anchor = anchor === undefined ? cursor : undefined;
    pin.setAttribute("aria-pressed", String(anchor !== undefined));
    pin.title = anchor === undefined ? "Measure changes from this sample" : "Clear reference";
    pin.setAttribute("aria-label", anchor === undefined ? "Set reference" : "Clear reference");
    pin.textContent = anchor === undefined ? "Δ Measure" : "Δ Clear";
    mark();
  });
  pin.textContent = "Δ Measure";
  pin.disabled = points.length < 2;
  const minus = button("Zoom out waveform", "minus", () => zoom((end - start) * 2));
  const plus = button("Zoom in waveform", "plus", () => zoom(Math.ceil((end - start) / 2)));
  const fit = button("Fit waveform", "focus", () => zoom(points.length - 1));
  const expand = button("Expand waveforms", "expand", () => {
    if (dialog.open) return dialog.close();
    dialog.append(panel);
    expand.replaceChildren("Close");
    expand.dataset.icon = "close";
    renderIcons(actions);
    expand.setAttribute("aria-label", "Close expanded waveforms");
    expand.title = "Close expanded waveforms";
    dialog.showModal();
    svg.focus();
  });
  dialog.onclose = () => {
    host.prepend(panel);
    expand.replaceChildren();
    expand.dataset.icon = "expand";
    renderIcons(actions);
    expand.setAttribute("aria-label", "Expand waveforms");
    expand.title = "Expand waveforms";
    expand.focus({ preventScroll: true });
  };
  renderIcons(actions);

  function zoom(span: number) {
    span = Math.min(points.length - 1, Math.max(1, span));
    start = Math.max(0, Math.min(points.length - 1 - span, cursor - Math.floor(span / 2)));
    end = start + span;
    redraw();
  }
  function mark() {
    graph?.mark(cursor, anchor);
    legend.replaceChildren();
    const readings = [measurement(axis.samples[cursor], axis.unit)];
    for (const [n, trace] of traces.entries()) {
      const item = document.createElement("span");
      item.className = "series-" + n;
      const at = trace.overlay?.indices[cursor] ?? cursor;
      const value = trace.values[at] ?? null;
      const text = trace.name + "  " + (at < 0 ? "No sample" : format(value, trace.unit));
      item.textContent = text;
      if (value !== null) item.title = value + " " + trace.unit;
      readings.push(text);
      if (anchor !== undefined) {
        const from = trace.values[trace.overlay?.indices[anchor] ?? anchor] ?? null;
        const delta = value === null || from === null ? NaN : value - from;
        item.append("  · Δ " + (Number.isFinite(delta) ? format(delta, trace.unit) : "—"));
      }
      legend.append(item);
    }
    if (anchor !== undefined) {
      const delta = document.createElement("span");
      delta.textContent = "From #" + (anchor + 1) + "  · Δ " + measurement(axis.samples[cursor] - axis.samples[anchor], axis.unit);
      legend.append(delta);
    }
    svg.setAttribute("aria-valuenow", String(cursor + 1));
    svg.setAttribute("aria-valuetext", readings.join(", "));
  }
  function redraw() {
    if (host.hidden) return;
    graph = drawPlot(svg, axis, traces, start, end);
    minus.disabled = fit.disabled = end - start === points.length - 1;
    plus.disabled = end - start <= 1;
    const origin = graph?.offset ? " · Δ from " + axis.samples[start] + " " + axis.unit : "";
    range.textContent = name + origin + "  ·  " + (start + 1) + "–" + (end + 1) + " of " + points.length;
    mark();
  }
  function inspect(e: PointerEvent) {
    if (!graph) return;
    const next = graph.nearest(e.clientX - svg.getBoundingClientRect().left);
    if (next !== cursor) select(next);
  }
  svg.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return;
    svg.focus({ preventScroll: true });
    svg.setPointerCapture(e.pointerId);
    inspect(e);
  };
  svg.onpointermove = e => {
    if (svg.hasPointerCapture(e.pointerId)) inspect(e);
  };
  svg.onkeydown = e => {
    const keys: Record<string, number> = { Home: 0, End: points.length - 1, ArrowLeft: cursor - 1,
      ArrowRight: cursor + 1, ArrowUp: cursor + 1, ArrowDown: cursor - 1 };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    select(Math.max(0, Math.min(points.length - 1, keys[e.key])));
  };
  const observer = new ResizeObserver(redraw);
  return {
    host,
    selection: () => ({ mode: mode.value, primary: primary.value, compare: compare.value }),
    restore(saved: { mode: string; primary: string; compare: string }) {
      mode.value = saved.mode;
      refreshOptions();
      primary.value = saved.primary;
      compare.value = saved.compare;
      refreshTraces();
    },
    show(index: number, resetDevice: boolean) {
      host.hidden = false;
      toolsHome.append(tools);
      cursor = index;
      if (cursor < start || cursor > end) zoom(end - start);
      if (!traces.length) refreshOptions();
      else if (resetDevice) {
        primary.value = device.value;
        refreshTraces();
      } else redraw();
      observer.observe(svg);
      host.scrollIntoView({ block: "nearest" });
    },
    hide() {
      observer.disconnect();
      host.hidden = true;
    },
    move(index: number) {
      cursor = index;
      if (cursor < start || cursor > end) zoom(end - start);
      else mark();
    },
  };
}
