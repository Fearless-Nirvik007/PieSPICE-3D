export function measurement(value: number, unit: string) {
  if (!unit) return String(Number(value.toPrecision(9)));
  const magnitude = Math.abs(value);
  for (const [scale, prefix] of [[1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]] as const) {
    if (magnitude >= scale) return Number((value / scale).toPrecision(9)) + " " + prefix + unit;
  }
  return Number(value.toPrecision(9)) + " " + unit;
}

export function voltageGain(voltage: number, drive: number) {
  return 20 * (Math.log10(voltage) - Math.log10(drive));
}
