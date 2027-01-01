import catalog from "../models/components.json" with { type: "json" };
import type { Layer } from "./layers";
import type { GridPoint } from "./coordinates";

export const definitions = {
  resistor: catalog.components.find(part => part.symbol === "resistor")!,
  source: catalog.components.find(part => part.symbol === "source")!,
  ground: catalog.components.find(part => part.symbol === "ground")!,
};
export type ComponentType = keyof typeof definitions;
export type ComponentValues = { name: string } & (
  | { type: "resistor"; ohms: number }
  | { type: "source"; volts: number }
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

export function componentRecord(item: Component) {
  const part = definitions[item.type];
  const parameters = [];
  if (item.type !== "ground") {
    const { name, unit } = part.parameters[0];
    parameters.push({ name, unit, value_si: item.type === "source" ? item.volts : item.ohms });
  }
  return {
    id: item.id, kind: part.kind, reference: item.name, layer_id: item.layer.uuid,
    x: item.x, y: item.y, rotation_deg: item.angle, terminals: item.terminals.map(pin => ({ ...pin })),
    parameters,
  };
}

export function componentLabel(item: Component) {
  if (item.type === "ground") return "Ground";
  return item.type === "source" ? item.volts + " V" : resistanceLabel(item.ohms);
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

export function resistanceLabel(ohms: number) {
  for (const [power, unit] of [[9, "GΩ"], [6, "MΩ"], [3, "kΩ"], [0, "Ω"],
    [-3, "mΩ"], [-6, "µΩ"], [-9, "nΩ"], [-12, "pΩ"]] as const) {
    if (ohms < 10 ** power) continue;
    const [digits, exponent] = ohms.toExponential().split("e");
    const scaled = Number(digits + "e" + (Number(exponent) - power));
    // Fall back to SI if the short label would change the stored value.
    if (parseResistance(scaled + unit) === ohms) return scaled + " " + unit;
  }
  return ohms + " Ω";
}

export function pinOffset(angle: number) {
  return [[2, 0], [0, 2], [-2, 0], [0, -2]][angle / 90];
}
