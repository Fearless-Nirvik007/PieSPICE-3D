import { definitions, parseSourceValue, parseVoltage } from "./components";
import type { WorkspaceObjects } from "./objects";

type Snapshot = ReturnType<WorkspaceObjects["snapshot"]>;
export type AC = {
  source_id: string; magnitude: number; phase_deg: number;
  scale: string; points: number; start_hz: number; stop_hz: number;
};
export type Spectrum = {
  kind: "ac"; spec: AC; reference: string; count: number; command: string; drive: string; unit: "Hz";
};

export function spectrum(snapshot: Snapshot, spec: AC): Spectrum | string {
  const source = snapshot.components.find(p => p.id === spec.source_id);
  if (!source || ![definitions.source.kind, definitions.current.kind].includes(source.kind)) {
    return "Place an independent voltage or current source for AC analysis.";
  }
  const { magnitude, phase_deg, scale, points, start_hz: a, stop_hz: b } = spec;
  if (!(magnitude >= 1e-30 && magnitude <= Number.MAX_SAFE_INTEGER)) return "Enter a positive AC magnitude.";
  if (!(Math.abs(phase_deg) <= 360)) return "Enter a phase between −360° and 360°.";
  if (!["lin", "dec", "oct"].includes(scale) || !Number.isInteger(points) || points < 1 || points > 4096) {
    return "Use a whole number from 1 to 4,096 for points.";
  }
  if (!(a >= 1e-30 && b >= a && b <= Number.MAX_SAFE_INTEGER) || (scale === "lin" && points === 1) !== (a === b)) {
    return "Use increasing positive frequencies. For a single frequency use lin 1 with equal limits.";
  }
  if (scale === "lin" && points > 1 && (b - a) / (points - 1) < b * 1e-10) return "Increase the frequency interval.";
  const log = scale === "dec" ? Math.log10 : Math.log2;
  const count = scale === "lin" ? points : 1 + Math.floor(points * log(b / a) + 1e-9);
  const size = snapshot.components.reduce((n, p) => n + 1 + p.terminals.length, 0) +
    snapshot.wires.length + snapshot.junctions.length + snapshot.vias.length;
  if (count > 4096 || 2 * count * size > 150000) return "Reduce the point count or frequency range.";
  const command = [".ac", scale, points, a, b].join(" ");
  return { kind: "ac", spec, command, drive: "AC " + magnitude + " " + phase_deg,
    reference: source.reference, count, unit: "Hz" };
}

export function frequenciesMatch(grid: Spectrum, frequencies: number[]) {
  const { scale, points, start_hz: a, stop_hz: b } = grid.spec;
  if (frequencies.length !== grid.count || !frequencies.every((f, i) =>
    Number.isFinite(f) && f > 0 && (i === 0 || f > frequencies[i - 1]))) return false;
  const matches = (at: (i: number) => number) =>
    frequencies.every((f, i) => Math.abs(f - at(i)) <= f * 1e-11);
  const n = frequencies.length - 1;
  if (!n) return matches(() => a);
  if (scale === "lin") return matches(i => a + (b - a) * i / n);
  return matches(i => a * (scale === "dec" ? 10 : 2) ** (i / points)) ||
    (scale === "dec" && b / a >= 10 && matches(i => a * (b / a) ** (i / n)));
}

function hz(input: string) {
  // Keep an explicit SI megahertz label distinct from SPICE's case-insensitive m.
  input = input.replace(/MHz\s*$/, "MegHz");
  const match = /^\+?(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?\s*(meg|[fpnuµμmkg]?)(?:hz)?$/i.exec(input.trim());
  if (!match || input.length > 64) return NaN;
  const power: Record<string, number> = { f: -15, p: -12, n: -9, u: -6, "µ": -6, "μ": -6,
    m: -3, "": 0, k: 3, meg: 6, g: 9 };
  return Number(match[1] + "e" + (Number(match[2] ?? 0) + power[match[3].toLowerCase()]));
}

export function acForm(snapshot: Snapshot, saved?: Spectrum) {
  const input = (id: string) => document.querySelector<HTMLInputElement>("#ac-" + id)!;
  const picker = document.querySelector<HTMLSelectElement>("#ac-source")!;
  const scale = document.querySelector<HTMLSelectElement>("#ac-scale")!;
  const magnitude = input("magnitude"), phase = input("phase"), command = input("command");
  const count = input("points"), start = input("start"), stop = input("stop");
  const sources = snapshot.components.filter(p => p.kind === definitions.source.kind || p.kind === definitions.current.kind);
  picker.replaceChildren();
  for (const p of sources) {
    const layer = snapshot.layers.find(l => l.id === p.layer_id)!;
    picker.add(new Option(p.reference + " · " + (p.kind === definitions.source.kind ? "Voltage" : "Current") +
      " · " + layer.name, p.id));
  }
  const spec = saved?.spec;
  if (spec) picker.value = spec.source_id;
  scale.value = spec?.scale ?? "dec";
  magnitude.value = String(spec?.magnitude ?? 1);
  phase.value = String(spec?.phase_deg ?? 0);
  count.value = String(spec?.points ?? 10);
  start.value = String(spec?.start_hz ?? 1);
  stop.value = String(spec?.stop_hz ?? "10k");
  let error = "";
  return (target: EventTarget | null): Spectrum | string => {
    const source = sources.find(p => p.id === picker.value);
    const volts = source?.kind === definitions.source.kind;
    document.getElementById("ac-level-label")!.textContent = "Magnitude (" + (volts ? "V" : "A") + ")";
    if (target === picker) magnitude.value = "1";
    if (target === command) {
      const args = command.value.trim().split(/\s+/);
      args[0] = args[0].toLowerCase();
      if (args[1]) args[1] = args[1].toLowerCase();
      error = args.length === 5 && args[0] === ".ac" && ["lin", "dec", "oct"].includes(args[1]) ?
        "" : "Enter .ac lin, dec or oct followed by points, start and stop.";
      if (args.slice(3).some(t => /MHz$/.test(t))) error = "Use Meg in SPICE text for megahertz, or m for millihertz.";
      scale.value = args[1] ?? "";
      count.value = args[2] ?? "";
      start.value = args[3] ?? "";
      stop.value = args[4] ?? "";
    } else if ([scale, count, start, stop].some(el => el === target)) error = "";
    document.getElementById("ac-count-label")!.textContent = scale.value === "dec" ? "Points / decade" :
      scale.value === "oct" ? "Points / octave" : "Total points";
    if (error) return error;
    const amp = volts ? parseVoltage(magnitude.value) : parseSourceValue("current", magnitude.value);
    const angle = phase.value.trim().replace(/^−/, "-").replace(/°$/, "");
    const settings = { source_id: picker.value, magnitude: typeof amp === "number" ? amp : NaN,
      phase_deg: /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(angle) ? Number(angle) : NaN,
      scale: scale.value, points: /^\d+$/.test(count.value.trim()) ? Number(count.value) : NaN,
      start_hz: hz(start.value), stop_hz: hz(stop.value) };
    const result = spectrum(snapshot, settings);
    if (target !== command) command.value = typeof result === "string" ? "" : result.command;
    return result;
  };
}
