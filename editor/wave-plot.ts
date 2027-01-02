// Chart geometry uses the checked abscissas, including adaptive time steps.
type Axis = { samples: number[]; unit: string; base?: number };
type Trace = { values: (number | null)[]; unit: string; overlay?: { samples: number[]; indices: number[] } };

const ns = "http://www.w3.org/2000/svg";
function shape(parent: SVGElement, name: string, attrs: Record<string, number | string>) {
  const el = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  parent.append(el);
  return el;
}

function tick(value: number, unit: string) {
  if (!unit) return String(Number(value.toPrecision(5)));
  if (unit === "°" || unit === "dB" || !value) return Number(value.toPrecision(4)) + " " + unit;
  const k = Math.floor(Math.log10(Math.abs(value)) / 3);
  const prefix = ["p", "n", "µ", "m", "", "k", "M", "G"][k + 4];
  return prefix === undefined ? Number(value.toPrecision(4)) + " " + unit :
    Number((value / 1000 ** k).toPrecision(4)) + " " + prefix + unit;
}

// Bound the loop even for a tiny interval far from zero.
function ticks(a: number, b: number, count: number) {
  const interval = Math.abs(b - a) / count;
  const power = 10 ** Math.floor(Math.log10(interval));
  const step = ([1, 2, 5].find(m => m * power >= interval) ?? 10) * power;
  const first = Math.ceil(Math.min(a, b) / step - 1e-10);
  const last = Math.floor(Math.max(a, b) / step + 1e-10);
  const values = [];
  for (let i = 0; i <= count + 1 && first + i <= last; i++) values.push((first + i) * step);
  return values;
}

export function drawPlot(svg: SVGSVGElement, axis: Axis, traces: Trace[], start: number, end: number) {
  const w = svg.clientWidth, h = svg.clientHeight;
  if (!w || !h) return;
  svg.replaceChildren();
  const left = 78, right = w - 36, top = 16, bottom = h - 29;
  const { samples, base } = axis;
  const scale = (n: number) => base ? Math.log(n) / Math.log(base) : n;
  const a = scale(samples[start]), b = scale(samples[end]);
  const x = (v: number) => a === b ? (left + right) / 2 : left + (v - a) / (b - a) * (right - left);
  const at = (i: number) => x(scale(samples[i]));
  const unit = traces[0].unit;
  const windows = traces.map(trace => {
    if (!trace.overlay) return { first: start, last: end, position: at };
    const times = trace.overlay.samples;
    const min = Math.min(samples[start], samples[end]), max = Math.max(samples[start], samples[end]);
    let first = 0, last = times.length - 1;
    while (first <= last && (times[first] < min || times[first] > max)) first++;
    while (last >= first && (times[last] < min || times[last] > max)) last--;
    return { first, last, position: (i: number) => x(scale(times[i])) };
  });
  const finite = traces.flatMap((t, i) => t.values.slice(windows[i].first, windows[i].last + 1)
    .filter((v): v is number => v !== null));
  // Scale first so opposite signs near the numeric limit cannot overflow the span.
  const factor = Math.max(...finite.map(Math.abs)) || 1;
  const low = finite.length ? Math.min(...finite) / factor : 0;
  const high = finite.length ? Math.max(...finite) / factor : 0;
  // Avoid magnifying round-off on a nominally constant response.
  const pad = low === high ? 0.5 : Math.max((high - low) * 0.065, 0.001);
  const y = (v: number) => top + (high - v / factor + pad) / (high - low + 2 * pad) * (bottom - top);
  const grid = shape(svg, "g", { class: "wave-grid" });
  const label = (x: number, y: number, align: string, value: string) => {
    shape(grid, "text", { x, y, "text-anchor": align }).textContent = value;
  };
  const divisions = Math.max(2, Math.floor((right - left) / 78));
  const stride = Math.max(1, Math.ceil((b - a) / divisions));
  const logTicks = base && b - a >= 1;
  const xt = a === b ? [a] : logTicks ?
    Array.from({ length: divisions + 1 }, (_, i) => Math.ceil(a - 1e-10) + i * stride).filter(v => v <= b + 1e-10) :
    ticks(a, b, divisions);
  if (xt.length < 2 && a !== b) xt.splice(0, xt.length, a, b);
  const valueAt = (v: number) => base ? base ** v : v;
  const offset = new Set(xt.map(v => tick(valueAt(v), axis.unit))).size !== xt.length;
  for (const v of xt) {
    const px = x(v);
    shape(grid, "line", { x1: px, x2: px, y1: top, y2: bottom });
    const value = valueAt(v);
    label(px, bottom + 19, "middle", offset ? "Δ" + tick(value - samples[start], axis.unit) : tick(value, axis.unit));
  }
  shape(grid, "rect", { x: left, y: top, width: right - left, height: bottom - top });
  if (!finite.length) {
    label((right + left) / 2, h / 2, "middle", unit === "°" ? "Phase undefined at zero" : "Zero output · −∞ dB");
  } else {
    const yt = ticks((low - pad) * factor, (high + pad) * factor, Math.max(3, Math.floor((bottom - top) / 29)));
    for (const v of yt) {
      const py = y(v);
      shape(grid, "line", { x1: left, x2: right, y1: py, y2: py, class: v === 0 ? "zero" : "" });
      label(left - 9, py + 4, "end", tick(v, unit));
    }
  }
  for (const [n, trace] of traces.entries()) {
    const layer = shape(svg, "g", { class: "wave-series series-" + n });
    const { first, last, position } = windows[n];
    const connected = (i: number, j: number) => {
      const p = trace.values[i], q = trace.values[j];
      return i >= first && j <= last && p !== null && q !== null && (unit !== "°" || Math.abs(p - q) <= 180);
    };
    let path = "";
    for (let i = first; i <= last; i++) {
      const value = trace.values[i];
      if (value === null) continue;
      const px = position(i), py = y(value);
      const join = connected(i - 1, i);
      path += (join ? "L" : "M") + px + " " + py;
      if (last - first < 25 || (!join && !connected(i, i + 1))) {
        shape(layer, "circle", { cx: px, cy: py, r: 2.5 });
      }
    }
    shape(layer, "path", { d: path });
  }
  const overlay = shape(svg, "g", { class: "wave-cursor" });
  return {
    offset,
    nearest(px: number) {
      let lo = start, hi = end;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (px > (at(mid) + at(mid + 1)) / 2) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    },
    mark(index: number, anchor?: number) {
      overlay.replaceChildren();
      if (anchor !== undefined && anchor >= start && anchor <= end) {
        shape(overlay, "line", { x1: at(anchor), x2: at(anchor), y1: top, y2: bottom, "stroke-dasharray": "4 3" });
      }
      const px = at(index);
      shape(overlay, "line", { x1: px, x2: px, y1: top, y2: bottom });
      for (const [n, trace] of traces.entries()) {
        const value = trace.values[trace.overlay?.indices[index] ?? index] ?? null;
        if (value !== null) shape(overlay, "circle", { class: "series-" + n, cx: px, cy: y(value), r: 4.5 });
      }
    },
  };
}
