import { definitions, parseSourceValue, parseVoltage } from "./components";
import type { WorkspaceObjects } from "./objects";

type Snapshot = ReturnType<WorkspaceObjects["snapshot"]>;
const pulseKeys = ["initial", "level", "delay", "rise", "fall", "width", "period"] as const;
type Pulse = { source_id: string } & Record<typeof pulseKeys[number], number>;
export type Transient = {
  step: number; stop: number; start: number; maximum: number | null; pulse: Pulse | null;
};
export type Timeline = {
  kind: "tran"; spec: Transient; command: string; drive: string; reference: string;
  unit: "s"; maxStep: number; limit: number;
};

function time(token: string) {
  const match = /^\+?(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?\s*([fpnuµμm]?)s?$/i.exec(token.trim());
  if (!match || token.length > 64) return NaN;
  const power: Record<string, number> = { f: -15, p: -12, n: -9, u: -6, "µ": -6, "μ": -6, m: -3, "": 0 };
  const value = Number(match[1] + "e" + (Number(match[2] ?? 0) + power[match[3].toLowerCase()]));
  return value === 0 && /[1-9]/.test(match[1]) ? NaN : value;
}

function valid(n: number) {
  return Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER && (n === 0 || Math.abs(n) >= 1e-30);
}

export function timeline(snapshot: Snapshot, spec: Transient): Timeline | string {
  const { step, stop, start, maximum, pulse } = spec;
  if (![step, stop, start, maximum ?? step].every(valid) || step <= 0 || step > stop) {
    return "Use a positive time step and stop time, such as 20u and 8m. Step must fit within stop time.";
  }
  if (start < 0 || start >= stop || (maximum !== null && maximum <= 0)) {
    return "Save from must be earlier than stop. Use a positive maximum step.";
  }
  const span = stop - start;
  const maxStep = maximum ?? Math.min(step, span / 50);
  const size = snapshot.components.reduce((n, p) => n + 1 + p.terminals.length, 0) +
    snapshot.wires.length + snapshot.junctions.length + snapshot.vias.length;
  const limit = Math.min(4096, Math.floor(150000 / Math.max(size, 1)));
  if (stop / maxStep > 4096 || span / maxStep > limit - 1) return "Shorten the run or increase the maximum step.";
  const args = [step, stop];
  if (start || maximum !== null) args.push(start);
  if (maximum !== null) args.push(maximum);
  let drive = "", reference = "";
  if (pulse) {
    const source = snapshot.components.find(p => p.id === pulse.source_id);
    if (!source || ![definitions.current.kind, definitions.source.kind].includes(source.kind)) {
      return "Choose an independent pulse source.";
    }
    const { initial, delay, rise, fall, width, period } = pulse;
    const values = pulseKeys.map(key => pulse[key]);
    if (!values.every(valid) || delay < 0 || delay >= stop || Math.min(rise, fall, width, period) <= 0) {
      return "Enter both levels, a delay before stop, and positive rise, fall, width and period.";
    }
    if (rise + width + fall > period * (1 + 1e-14)) return "Rise, width and fall must fit within one period.";
    if (Math.min(rise, fall, width, period) < stop * 1e-12 || (stop - delay) / period > 256) {
      return "Use longer pulse intervals or a shorter run, up to 256 cycles.";
    }
    reference = source.reference;
    drive = "DC " + initial + " PULSE(" + values.join(" ") + ")";
  }
  return { kind: "tran", spec, command: ".tran " + args.join(" "), drive, reference, unit: "s", maxStep, limit };
}

export function transientForm(snapshot: Snapshot, saved?: Timeline) {
  const input = (id: string) => document.querySelector<HTMLInputElement>("#" + id)!;
  const picker = document.querySelector<HTMLSelectElement>("#pulse-source")!;
  const command = input("tran-command"), expression = input("pulse-command");
  const times = ["step", "stop", "start", "max"].map(k => input("tran-" + k));
  const fields = pulseKeys.map(k => input("pulse-" + k));
  const sources = snapshot.components.filter(p => p.kind === definitions.source.kind || p.kind === definitions.current.kind);
  picker.replaceChildren(new Option("None · Keep source values as drawn", ""));
  for (const p of sources) {
    const layer = snapshot.layers.find(l => l.id === p.layer_id)!;
    picker.add(new Option(p.reference + " · " + (p.kind === definitions.source.kind ? "Voltage" : "Current") +
      " · " + layer.name, p.id));
  }
  const spec = saved?.spec;
  picker.value = spec?.pulse?.source_id ?? "";
  const savedTimes = spec ? [spec.step, spec.stop, spec.start, spec.maximum] : [];
  times.forEach((el, i) => el.value = String(savedTimes[i] ?? ""));
  fields.forEach((el, i) => el.value = String(spec?.pulse?.[pulseKeys[i]] ?? ""));
  command.value = saved?.command ?? "";
  expression.value = saved?.drive ? saved.drive.slice(saved.drive.indexOf("PULSE")) : "";
  let commandError = "", pulseError = "";

  return (target: EventTarget | null) => {
    const source = sources.find(p => p.id === picker.value);
    document.getElementById("pulse-fields")!.hidden = !source;
    if (target === command) {
      const args = command.value.trim().split(/\s+/);
      commandError = args[0].toLowerCase() === ".tran" && args.length >= 3 && args.length <= 5 ?
        "" : "Enter .tran step stop with optional start and maximum step.";
      times.forEach((el, i) => el.value = args[i + 1] ?? "");
    } else if (times.some(el => el === target)) commandError = "";
    const [step, stop, start, maximum] = times.map(el => time(el.value));
    const settings: Transient = { step, stop, start: times[2].value.trim() ? start : 0,
      maximum: times[3].value.trim() ? maximum : null, pulse: null };
    const base = timeline(snapshot, settings);
    if (target !== command && !commandError) command.value = typeof base === "string" ? "" : base.command;
    if (target === picker) {
      fields.forEach(el => el.value = "");
      expression.value = pulseError = "";
    }
    if (source) {
      const voltage = source.kind === definitions.source.kind;
      document.getElementById("pulse-help")!.textContent = "Levels in " + (voltage ? "volts" : "amperes") +
        ". Initial sets the starting DC bias for this run only.";
      if (target === expression) {
        const match = /^pulse\s*\(([^()]*)\)$/i.exec(expression.value.trim());
        const args = match?.[1].trim().split(/\s+/) ?? [];
        pulseError = args.length === 7 ? "" : "Use PULSE(initial level delay rise fall width period).";
        fields.forEach((el, i) => el.value = (args[i] ?? "").replace(/M(?=[AV]?$)/, "m"));
      } else if (fields.some(el => el === target)) pulseError = "";
      const values = fields.map((el, i) => i > 1 ? time(el.value) :
        voltage ? parseVoltage(el.value) : parseSourceValue("current", el.value));
      const validValues = values.every(v => typeof v === "number" && valid(v));
      if (target !== expression && !pulseError) expression.value = validValues ? "PULSE(" + values.join(" ") + ")" : "";
      if (pulseError) return pulseError;
      if (!validValues) return "Enter the pulse levels and times, or a complete PULSE expression.";
      const [initial, level, delay, rise, fall, width, period] = values as number[];
      settings.pulse = { source_id: source.id, initial, level, delay, rise, fall, width, period };
    }
    return commandError || timeline(snapshot, settings);
  };
}
