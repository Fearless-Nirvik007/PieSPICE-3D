import catalog from "../models/components.json" with { type: "json" };
import type { Layer } from "./layers";
import type { GridPoint } from "./coordinates";

export const definitions = {
  resistor: catalog.components.find(part => part.symbol === "resistor")!,
  capacitor: catalog.components.find(part => part.symbol === "capacitor")!,
  inductor: catalog.components.find(part => part.symbol === "inductor")!,
  source: catalog.components.find(part => part.symbol === "source")!,
  current: catalog.components.find(part => part.symbol === "current")!,
  vcvs: catalog.components.find(part => part.symbol === "vcvs")!,
  vccs: catalog.components.find(part => part.symbol === "vccs")!,
  cccs: catalog.components.find(part => part.symbol === "cccs")!,
  ccvs: catalog.components.find(part => part.symbol === "ccvs")!,
  diode: catalog.components.find(part => part.symbol === "diode")!,
  npn: catalog.components.find(part => part.symbol === "npn")!,
  pnp: catalog.components.find(part => part.symbol === "pnp")!,
  nmos: catalog.components.find(part => part.symbol === "nmos")!,
  pmos: catalog.components.find(part => part.symbol === "pmos")!,
  ground: catalog.components.find(part => part.symbol === "ground")!,
};
export type ComponentType = keyof typeof definitions;
export type Semiconductor = "diode" | "npn" | "pnp" | "nmos" | "pmos";
export function isSemiconductor(type: ComponentType): type is Semiconductor {
  return type === "diode" || type === "npn" || type === "pnp" || type === "nmos" || type === "pmos";
}
export function semiconductorKind(kind: string) {
  return (["diode", "npn", "pnp", "nmos", "pmos"] as const).find(type => definitions[type].kind === kind);
}

export type ComponentValues = { name: string } & (
  | { type: "capacitor"; farads: number }
  | { type: "inductor"; henries: number }
  | { type: "resistor"; ohms: number }
  | { type: "source"; volts: number }
  | { type: "current"; amps: number }
  | { type: "vcvs" | "vccs"; gain: number }
  | { type: "cccs" | "ccvs"; gain: number; controlId?: string }
  | { type: Semiconductor; model: readonly number[] }
  | { type: "ground" }
);

export type Component = ComponentValues & {
  readonly layer: Layer;
  readonly id: string;
  readonly terminals: readonly { id: string; name: string }[];
  x: number;
  y: number;
  angle: number;
};

// Keep device acronyms uppercase inside commands and dialog titles.
export function partName(name: string) {
  return name === name.toUpperCase() ? name : name.toLowerCase();
}

export function validReference(name: string, prefix: string) {
  return name.length <= 24 && name.toUpperCase().startsWith(prefix) &&
    /^[a-z0-9_]+$/i.test(name.slice(prefix.length));
}

export function createComponent(values: ComponentValues, layer: Layer, point: GridPoint, angle = 0): Component {
  return {
    ...values, layer, x: point.x, y: point.y, angle,
    id: crypto.randomUUID(),
    terminals: definitions[values.type].terminals.map(name => ({ id: crypto.randomUUID(), name })),
  };
}

export function valueSI(item: Exclude<ComponentValues, { type: "ground" | Semiconductor }>) {
  switch (item.type) {
    case "capacitor": return item.farads;
    case "inductor": return item.henries;
    case "resistor": return item.ohms;
    case "source": return item.volts;
    case "current": return item.amps;
    default: return item.gain;
  }
}

export function valuedComponent(type: Exclude<ComponentType, "ground" | Semiconductor>, name: string, value: number, controlId?: string): ComponentValues {
  switch (type) {
    case "capacitor": return { type, name, farads: value };
    case "inductor": return { type, name, henries: value };
    case "resistor": return { type, name, ohms: value };
    case "source": return { type, name, volts: value };
    case "current": return { type, name, amps: value };
    case "vcvs": case "vccs": return { type, name, gain: value };
    case "cccs": case "ccvs": return { type, name, gain: value, controlId };
  }
}

export function componentRecord(item: Component) {
  const part = definitions[item.type];
  const parameters = item.type === "ground" ? [] : part.parameters.map(({ name, unit }, index) => ({
    name, unit, value_si: "model" in item ? item.model[index] : valueSI(item),
  }));
  return {
    id: item.id, kind: part.kind, reference: item.name, layer_id: item.layer.uuid,
    x: item.x, y: item.y, rotation_deg: item.angle, terminals: item.terminals.map(pin => ({ ...pin })),
    parameters,
    ...("controlId" in item && item.controlId ? { control_id: item.controlId } : {}),
  };
}

export function componentLabel(item: Component) {
  if (item.type === "ground") return "Ground";
  if ("model" in item) return definitions[item.type].name;
  if (item.type === "source") return item.volts + " V";
  if (item.type === "vcvs" || item.type === "cccs") return "×" + item.gain;
  return engineeringLabel(item.type, valueSI(item));
}

// Preserve the input mantissa when applying a multiplier, including subnormal values.
const powers: Record<string, number> = { p: -12, n: -9, u: -6, "µ": -6, "μ": -6, m: -3,
  "": 0, k: 3, meg: 6, g: 9 };
export function parseVoltage(input: string): number | string {
  if (input.length > 64) return "Use at most 64 characters, including any exponent and unit.";
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?\s*(meg|[pnuµμmkG]?)\s*(V)?$/iu
    .exec(input.trim().replace(/^−/, "-"));
  if (!match) return "Enter a DC voltage, for example 0, −0.2 V or 200 mV.";
  const [, mantissa, exponent, prefix, unit] = match;
  if (prefix === "M" && unit !== "V") return "Use Meg or MV for megavolts, or mV for millivolts.";
  const power = prefix === "M" ? 6 : powers[prefix.toLowerCase()];
  const value = Number(mantissa + "e" + (Number(exponent ?? 0) + power));
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER ||
      (value === 0 && /[1-9]/.test(mantissa))) {
    return "Voltage is outside the circuit model’s numeric range.";
  }
  return value || 0;
}

export function parseResistance(input: string): number | string {
  if (input.length > 64) return "Use at most 64 characters, including any exponent and unit.";
  const match = /^\+?(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?\s*(meg|[pnuµμmkG]?)\s*(Ω|ohms?)?$/iu.exec(input.trim());
  if (!match) return "Enter a positive resistance, for example 470, 4.7k or 2Meg.";
  const [, mantissa, exponent, prefix, unit] = match;
  if (prefix === "M" && unit !== "Ω") return "Use Meg or MΩ for megaohms, or m for milliohms.";
  const power = prefix === "M" ? 6 : powers[prefix.toLowerCase()];
  const value = Number(mantissa + "e" + (Number(exponent ?? 0) + power));
  if (!Number.isFinite(value) || value <= 0 || value > Number.MAX_SAFE_INTEGER) {
    return "Resistance must be greater than zero and within the circuit model’s numeric range.";
  }
  return value;
}

type Passive = "resistor" | "capacitor" | "inductor";

export function parseSourceValue(type: "current" | "vcvs" | "vccs" | "cccs" | "ccvs", input: string): number | string {
  const { label, unit } = definitions[type].parameters[0];
  const expected = unit === "ohm" ? "Ω" : unit === "1" ? "" : unit;
  if (input.length > 64) return "Use at most 64 characters, including any exponent and unit.";
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?\s*(meg|Meg|[pnuµμmkMG]?)\s*(A|S|Ω|ohms?)?$/u
    .exec(input.trim().replace(/^−/, "-"));
  if (!match || (match[4] && match[4].replace(/^ohms?$/, "Ω") !== expected)) {
    return "Enter a signed " + label.toLowerCase() + (expected ? " in " + expected : " without units") + ".";
  }
  const [, mantissa, exponent, prefix, suffix] = match;
  if (prefix === "M" && !suffix) return "Use Meg for mega or m for milli.";
  const power = prefix === "M" ? 6 : powers[prefix.toLowerCase()];
  const value = Number(mantissa + "e" + (Number(exponent ?? 0) + power));
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER ||
      (value === 0 && /[1-9]/.test(mantissa))) return label + " is outside the circuit model’s numeric range.";
  return value || 0;
}

export function parsePassive(type: Passive, input: string): number | string {
  if (type === "resistor") return parseResistance(input);
  const { label, unit } = definitions[type].parameters[0];
  if (input.length > 64) return "Use at most 64 characters, including any exponent and unit.";
  // Uppercase F is the unit. Require fF for femtofarads to avoid an ambiguous bare f.
  const match = /^\+?(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?\s*(Meg|meg|[fpnuµμmkMG]?)\s*([FH]?)$/u.exec(input.trim());
  if (!match || (match[4] && match[4] !== unit) || (!match[4] && /^[Mf]$/.test(match[3]))) {
    return "Enter a positive value in " + unit + ", for example " + (type === "capacitor" ? "100 nF." : "2.2 mH.");
  }
  const [, mantissa, exponent, prefix] = match;
  const power = prefix === "f" ? -15 : prefix === "M" ? 6 : powers[prefix.toLowerCase()];
  const value = Number(mantissa + "e" + (Number(exponent ?? 0) + power));
  if (!Number.isFinite(value) || value <= 0 || value > Number.MAX_SAFE_INTEGER) {
    return label + " must be greater than zero and within the circuit model’s numeric range.";
  }
  return value;
}

export function resistanceLabel(ohms: number) {
  return engineeringLabel("resistor", ohms);
}

function engineeringLabel(type: Passive | "current" | "vccs" | "ccvs", value: number) {
  const base = type === "resistor" || type === "ccvs" ? "Ω" : definitions[type].parameters[0].unit;
  const parse = (text: string) => type === "current" || type === "vccs" || type === "ccvs" ?
    parseSourceValue(type, text) : parsePassive(type, text);
  for (const [power, prefix] of [[9, "G"], [6, "M"], [3, "k"], [0, ""],
    [-3, "m"], [-6, "µ"], [-9, "n"], [-12, "p"], [-15, "f"]] as const) {
    if (Math.abs(value) < 10 ** power) continue;
    const unit = prefix + base;
    const [digits, exponent] = value.toExponential().split("e");
    const scaled = Number(digits + "e" + (Number(exponent) - power));
    // Fall back to SI if the short label would change the stored value.
    if (parse(scaled + unit) === value) return scaled + " " + unit;
  }
  return value + " " + base;
}

export function pinOffset(angle: number) {
  return [[2, 0], [0, 2], [-2, 0], [0, -2]][angle / 90];
}

// Drain/collector, gate/base, source/emitter, then MOS body.
export function transistorOffset(angle: number, index: number) {
  return pinOffset((angle + 90 * (index + 1)) % 360);
}

export function parseModelValue(input: string, rule: { label: string; unit: string; domain: string }) {
  const { label, unit, domain } = rule;
  const text = input.trim().replace(/^−/, "-").replace("A/V^2", "A/V²");
  // A bare m in a geometry field denotes metres. Use mm for millimetres.
  const numeric = unit !== "1" && text.endsWith(unit) ? text.slice(0, -unit.length).trim() : text;
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?\s*(meg|Meg|[fpnuµμmkG]?)$/u.exec(numeric);
  if (input.length > 64 || !match || (unit === "1" && match[3])) {
    return "Enter " + label.toLowerCase() + (unit === "1" ? " without units." : " in " + unit + ".");
  }
  const [, digits, exponent, prefix] = match;
  const power = prefix === "f" ? -15 : powers[prefix.toLowerCase()];
  const value = Number(digits + "e" + (Number(exponent ?? 0) + power));
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER ||
      (value === 0 && /[1-9]/.test(digits))) return label + " is outside the numeric range.";
  if (domain === "positive" && value <= 0) return label + " must be positive.";
  return value || 0;
}
