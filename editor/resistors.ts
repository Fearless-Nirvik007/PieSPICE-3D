import catalog from "../models/components.json" with { type: "json" };
import type { Layer } from "./layers";
import type { GridPoint } from "./coordinates";

export const resistor = catalog.components.find(part => part.symbol === "resistor")!;

export type ResistorValues = { name: string; ohms: number };
export type Resistor = ResistorValues & {
  type: "resistor";
  readonly layer: Layer;
  readonly id: string;
  readonly terminals: readonly { id: string; name: string }[];
  x: number;
  y: number;
  angle: number;
};

export function createResistor(values: ResistorValues, layer: Layer, point: GridPoint, angle: number): Resistor {
  return {
    type: "resistor", layer, x: point.x, y: point.y, angle, name: values.name, ohms: values.ohms,
    id: crypto.randomUUID(),
    terminals: resistor.terminals.map(name => ({ id: crypto.randomUUID(), name })),
  };
}

export function componentRecord(item: Resistor) {
  const { name, unit } = resistor.parameters[0];
  return {
    id: item.id, kind: resistor.kind, reference: item.name, layer_id: item.layer.uuid,
    x: item.x, y: item.y, rotation_deg: item.angle, terminals: item.terminals.map(pin => ({ ...pin })),
    parameters: [{ name, unit, value_si: item.ohms }],
  };
}

// Preserve the input mantissa when applying a multiplier, including subnormal values.
const powers: Record<string, number> = { p: -12, n: -9, u: -6, "µ": -6, "μ": -6, m: -3,
  "": 0, k: 3, meg: 6, g: 9 };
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
