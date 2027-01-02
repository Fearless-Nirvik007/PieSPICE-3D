import { definitions } from "./components";
import type { WorkspaceObjects } from "./objects";
import type { Grid } from "./dc-sweep";
import type { Timeline } from "./transient";
import type { Spectrum } from "./ac";

type Snapshot = ReturnType<WorkspaceObjects["snapshot"]>;
type Analysis = Grid | Timeline | Spectrum | undefined;
export type Steps = {
  kind: "step"; reference: string; unit: string; command: string;
  spec: { componentId: string; parameter: string; values: number[] };
  constants: string; tokens: string[]; list: boolean;
};

export function parameterLabel(value: number, unit: string) {
  if (!unit) return String(value);
  if (!value) return "0 " + unit;
  const [digits, exponent] = value.toExponential().split("e");
  const k = Math.floor(Number(exponent) / 3);
  const prefix = ["f", "p", "n", "µ", "m", "", "k", "M", "G"][k + 5];
  if (prefix === undefined) return value + " " + unit;
  const scaled = Number(digits + "e" + (Number(exponent) - k * 3));
  return scaled + " " + prefix + unit;
}

function targets(snapshot: Snapshot) {
  const layers = new Map(snapshot.layers.map(l => [l.id, l.name]));
  return snapshot.components.flatMap(part => {
    const definition = Object.values(definitions).find(d => d.kind === part.kind)!;
    return part.parameters.map((p, index) => {
      const rule = definition.parameters[index];
      const reference = part.reference + (part.parameters.length > 1 ? "." + p.name : "");
      const unit = p.unit === "ohm" ? "Ω" : p.unit === "1" ? "" : p.unit;
      return { reference, parameter: p.name, componentId: part.id, unit, label: rule.label,
        layer: layers.get(part.layer_id), positive: rule.domain === "positive", value: p.value_si };
    });
  });
}
type Target = ReturnType<typeof targets>[number];

export function variant(snapshot: Snapshot, steps: Steps, value: number): Snapshot {
  const { componentId, parameter } = steps.spec;
  return { ...snapshot, components: snapshot.components.map(part => part.id !== componentId ? part : {
    ...part, parameters: part.parameters.map(p => p.name === parameter ? { ...p, value_si: value } : p),
  }) };
}

const powers: Record<string, number> = { f: -15, p: -12, n: -9, u: -6, "µ": -6, "μ": -6,
  m: -3, "": 0, k: 3, meg: 6, g: 9 };

function numeric(text: string) {
  const parts = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:e([+-]?\d+))?(meg|[fpnuµμmkg]?)$/iu.exec(text.replace(/^−/, "-"));
  if (!parts || text.length > 64 || text.endsWith("F")) return NaN;
  const value = Number(parts[1] + "e" + (Number(parts[2] ?? 0) + powers[parts[3].toLowerCase()]));
  return value === 0 && /[1-9]/.test(parts[1]) ? NaN : value;
}

const valid = (n: number) => Math.abs(n) <= Number.MAX_SAFE_INTEGER && (n === 0 || Math.abs(n) >= 1e-30);

// Work in integer decimal steps so crossing zero and landing on the stop are exact.
function linear([start, stop, step]: number[]): number[] | string {
  const decimal = [start, stop, step].map(value => {
    const [m, e] = value.toExponential().split("e");
    return { digits: BigInt(m.replace(".", "")), exponent: Number(e) - (m.split(".")[1]?.length ?? 0) };
  });
  const power = Math.min(...decimal.map(n => n.exponent));
  const [a, b, d] = decimal.map(n => n.digits * 10n ** BigInt(n.exponent - power));
  if (!d || (b - a) * d <= 0n) return "Use a nonzero step toward a different stop value.";
  if ((b - a) % d) return "Choose a step that reaches the stop exactly.";
  const count = (b - a) / d + 1n;
  if (count > 32n) return "Use 2 to 32 parameter values.";
  return Array.from({ length: Number(count) }, (_, i) => Number((a + BigInt(i) * d) + "e" + power));
}

function plan(snapshot: Snapshot, target: Target, constants: string, list: boolean, tokens: string[],
  grid: Analysis): Steps | string {
  if ((grid?.kind === "dc" && grid.spec.source_id === target.componentId) ||
      (grid?.kind === "tran" && grid.spec.pulse?.source_id === target.componentId)) {
    return "Choose a different parameter. This source is already overridden by the analysis.";
  }
  const names = new Map<string, number>();
  if (constants) {
    const [command, ...pairs] = constants.split(/\s+/);
    if (command.toLowerCase() !== ".param" || !pairs.length) return "Enter .param name=value or leave constants empty.";
    for (const pair of pairs) {
      const match = /^([a-z][a-z0-9_]{0,31})=(.+)$/i.exec(pair);
      const name = match?.[1].toLowerCase();
      if (!match || !name || names.has(name) || !valid(numeric(match[2]))) return "Use unique .param names and numeric values.";
      names.set(name, numeric(match[2]));
    }
  }
  const used = new Set<string>();
  const args = tokens.map(token => {
    const name = /^\{([a-z][a-z0-9_]*)\}$/i.exec(token)?.[1].toLowerCase();
    if (name) used.add(name);
    return name ? names.get(name) ?? NaN : numeric(token);
  });
  if (args.length < 2 || args.length > 32 || (!list && args.length !== 3)) return "Use a range or a list of 2 to 32 values.";
  if (!args.every(valid)) return "Enter numbers in SI units or defined {names}. Use Meg for mega and m for milli.";
  if (names.size !== used.size) return "Reference each .param constant as {name} in the sweep values.";
  const values = list ? args : linear(args);
  if (typeof values === "string") return values;
  if (!values.every(valid) || (target.positive && values.some(v => v <= 0))) return "Check the allowed range for " + target.label + ".";
  const sign = Math.sign(values[1] - values[0]);
  if (!sign || values.some((v, i) => i && Math.sign(v - values[i - 1]) !== sign)) {
    return "Use distinct values in ascending or descending order.";
  }
  const size = snapshot.components.reduce((n, p) => n + 1 + p.terminals.length, 0) +
    snapshot.wires.length + snapshot.junctions.length + snapshot.vias.length;
  const samples = grid?.kind === "ac" ? 2 * grid.count : grid?.kind === "tran" ? 1 : grid?.count ?? 1;
  if (samples * size * values.length > 600000) return "Reduce the parameter count or the analysis range.";
  const command = ".step param " + target.reference + (list ? " list " : " ") + tokens.join(" ");
  return { kind: "step", command, constants, list, tokens, unit: target.unit, reference: target.reference,
    spec: { componentId: target.componentId, parameter: target.parameter, values } };
}

export function refreshSteps(snapshot: Snapshot, saved: Steps, grid: Analysis) {
  const target = targets(snapshot).find(p => p.componentId === saved.spec.componentId && p.parameter === saved.spec.parameter);
  return target ? plan(snapshot, target, saved.constants, saved.list, saved.tokens, grid) : "Parameter unavailable.";
}

export function parameterForm(snapshot: Snapshot, saved: Steps | undefined, enabled: boolean) {
  const options = targets(snapshot);
  const input = (id: string) => document.querySelector<HTMLInputElement>("#step-" + id)!;
  const toggle = input("enabled"), constants = input("constants"), command = input("command"), values = input("values");
  const picker = document.querySelector<HTMLSelectElement>("#step-target")!;
  const mode = document.querySelector<HTMLSelectElement>("#step-mode")!;
  const fields = [input("start"), input("stop"), input("increment")];
  const fill = (list: boolean, tokens: string[]) => {
    mode.value = list ? "list" : "linear";
    values.value = list ? tokens.join(" ") : "";
    fields.forEach((field, i) => field.value = list ? "" : tokens[i] ?? "");
  };
  toggle.checked = enabled;
  picker.replaceChildren();
  for (const p of options) picker.add(new Option(p.reference + " · " + p.label + " · " + p.layer, p.reference));
  if (saved) picker.value = saved.reference;
  constants.value = saved?.constants ?? "";
  command.value = saved?.command ?? "";
  fill(saved?.list ?? false, saved?.tokens ?? []);
  let error = "";
  return (event: EventTarget | null, grid: Analysis) => {
    document.getElementById("step-fields")!.hidden = !toggle.checked;
    if (!toggle.checked) return;
    if (!options.length) return "Place a component with a numeric parameter first.";
    if (event === command) {
      const [verb, param, ref, ...args] = command.value.trim().split(/\s+/);
      const match = options.find(p => p.reference.toLowerCase() === ref?.toLowerCase());
      const list = args[0]?.toLowerCase() === "list";
      error = verb.toLowerCase() === ".step" && param?.toLowerCase() === "param" && match &&
        (list || args.length === 3) ? "" : "Enter .step param target start stop step or .step param target list values.";
      if (match) picker.value = match.reference;
      fill(list, list ? args.slice(1) : args);
    } else if ([picker, mode, values, ...fields].some(el => el === event)) {
      error = "";
      if (event === picker) fill(mode.value === "list", []);
    }
    const list = mode.value === "list";
    document.getElementById("step-list")!.hidden = !list;
    document.getElementById("step-range")!.hidden = list;
    const target = options[picker.selectedIndex];
    document.getElementById("step-help")!.textContent = "As drawn · " + parameterLabel(target.value, target.unit) +
      " · Enter " + (target.positive ? "positive " : "") + "numbers" + (target.unit ? " in " + target.unit : "") +
      " without units. Use m for milli, Meg for mega.";
    if (error) return error;
    const tokens = list ? values.value.trim().split(/\s+/) : fields.map(i => i.value.trim());
    const result = plan(snapshot, target, constants.value.trim(), list, tokens, grid);
    if (event !== command) command.value = ".step param " + target.reference + (list ? " list " : " ") + tokens.join(" ");
    return result;
  };
}
