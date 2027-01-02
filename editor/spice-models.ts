import { definitions, semiconductorKind, validReference, type Semiconductor } from "./components";
import type { WorkspaceObjects } from "./objects";

export type ModelCard = { name: string; type: Semiconductor; values: number[] };
export const maxLibraryBytes = 256 * 1024;
const maxCards = 512;
const families = ["diode", "npn", "pnp", "nmos", "pmos"] as const;
const validName = /^[a-z0-9_][a-z0-9_.-]{0,63}$/i;

export const family = (type: Semiconductor) => type === "diode" ? "D" : type.toUpperCase();
export const geometry = (name: string) => name === "w" || name === "l";
const rules = (type: Semiconductor) => definitions[type].parameters.filter(p => !geometry(p.name));
const mos = (type: Semiconductor) => definitions[type].prefix === "M";

function checkValue(value: number, rule: { name: string; domain: string }) {
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    throw new Error(rule.name.toUpperCase() + " is outside the numeric range.");
  }
  if (rule.domain === "positive" && value <= 0) throw new Error(rule.name.toUpperCase() + " must be positive.");
}

// The component owns W and L. Only model coefficients cross the library boundary.
export function deviceCard(type: Semiconductor, reference: string, parameters: { name: string; value_si: number }[]): ModelCard {
  const spec = definitions[type];
  if (!validReference(reference, spec.prefix) || parameters.length !== spec.parameters.length) {
    throw new Error("Invalid semiconductor instance.");
  }
  const values: number[] = [];
  spec.parameters.forEach((rule, i) => {
    if (parameters[i].name !== rule.name) throw new Error("Unexpected semiconductor parameter.");
    checkValue(parameters[i].value_si, rule);
    if (!geometry(rule.name)) values.push(parameters[i].value_si);
  });
  return { name: "PS_" + reference, type, values };
}

export function projectCards(snapshot: ReturnType<WorkspaceObjects["snapshot"]>) {
  return snapshot.components.flatMap(part => {
    const type = semiconductorKind(part.kind);
    return type ? [deviceCard(type, part.reference, part.parameters)] : [];
  }).sort((a, b) => a.name.toUpperCase() < b.name.toUpperCase() ? -1 : 1);
}

export function modelLine({ name, type, values }: ModelCard) {
  const spec = rules(type);
  if (!validName.test(name) || values.length !== spec.length) throw new Error("Invalid SPICE model.");
  const fields = mos(type) ? ["LEVEL=1"] : [];
  spec.forEach((rule, i) => {
    checkValue(values[i], rule);
    fields.push(rule.name.toUpperCase() + "=" + values[i]);
  });
  return ".model " + name + " " + family(type) + " (" + fields.join(" ") + ")";
}

export function modelLibrary(cards: ModelCard[]) {
  if (!cards.length || cards.length > maxCards) throw new Error("Select between 1 and 512 models.");
  if (new Set(cards.map(card => card.name.toUpperCase())).size !== cards.length) {
    throw new Error("Model names must be unique.");
  }
  return "* PieSPICE 3D model library\n" + cards.map(modelLine).join("\n") + "\n";
}

const scales: Record<string, number> = { t: 12, g: 9, meg: 6, k: 3, "": 0,
  m: -3, u: -6, "µ": -6, "μ": -6, n: -9, p: -12, f: -15 };

function number(token: string) {
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:e([+-]?\d+))?(meg|[tgkmuµμnpf]?)$/i.exec(token);
  if (!match || token.length > 64) throw new Error("Expected a numeric literal or SPICE multiplier.");
  const power = Number(match[2] ?? 0) + scales[match[3].toLowerCase()];
  const value = Number(match[1] + "e" + power);
  if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(match[1]))) throw new Error("Unrepresentable model value.");
  return value || 0;
}

function parseCard(line: string): ModelCard {
  const head = /^\.model\s+(\S+)\s+([a-z0-9]+)(?=\s|\()/i.exec(line);
  if (!head) throw new Error("Expected a .model card. Other circuit statements are unsupported.");
  const [, name, kind] = head;
  if (!validName.test(name)) throw new Error("Use a model name of up to 64 letters, digits, underscores, dots or hyphens.");
  const type = families.find(t => family(t) === kind.toUpperCase());
  if (!type) throw new Error("Supported model families are D, NPN, PNP, NMOS and PMOS.");
  let body = line.slice(head[0].length).trim();
  if (body.startsWith("(") && body.endsWith(")")) body = body.slice(1, -1).trim();
  if (/[()]/.test(body)) throw new Error("Use one balanced pair of parentheses around the fields.");
  const spec = rules(type);
  const fields = new Map<string, number>();
  // Consume the whole parameter list. A stray token must never get dropped.
  const field = /([a-z][a-z0-9_]*)\s*=\s*([^\s,]+)/iy;
  const separator = /(?:\s*,\s*|\s+)/y;
  while (field.lastIndex < body.length) {
    const match = field.exec(body);
    if (!match) throw new Error("Expected parameter=value pairs separated by spaces or commas.");
    const key = match[1].toLowerCase();
    if (fields.has(key)) throw new Error("Duplicate field " + key.toUpperCase() + ".");
    if (mos(type) && geometry(key)) throw new Error("Set W and L on the MOSFET instance.");
    if (key !== "level" && !spec.some(p => p.name === key)) {
      throw new Error("Unsupported " + family(type) + " field " + key.toUpperCase() + ".");
    }
    const value = number(match[2]);
    if (key === "level" && value !== 1) throw new Error("Only LEVEL=1 is supported.");
    fields.set(key, value);
    if (field.lastIndex === body.length) break;
    separator.lastIndex = field.lastIndex;
    if (!separator.exec(body) || separator.lastIndex === body.length) throw new Error("Invalid field separator.");
    field.lastIndex = separator.lastIndex;
  }
  if (mos(type) && !fields.has("level")) throw new Error("Specify LEVEL=1 for MOSFETs.");
  const values = spec.map(rule => {
    const value = fields.get(rule.name);
    if (value === undefined) throw new Error("Missing " + rule.name.toUpperCase() + " for " + name + ".");
    checkValue(value, rule);
    return value;
  });
  return { name, type, values };
}

export function parseModels(text: string) {
  if (text.length > maxLibraryBytes || new TextEncoder().encode(text).length > maxLibraryBytes) {
    throw new Error("Model libraries are limited to 256 KiB.");
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/.test(text)) throw new Error("Expected a UTF-8 text library.");
  const cards: ModelCard[] = [];
  const names = new Set<string>();
  let start = 0, pending = "";
  function finish() {
    if (!pending) return;
    try {
      if (cards.length === maxCards) throw new Error("Import at most 512 models at once.");
      const card = parseCard(pending);
      const key = card.name.toUpperCase();
      if (names.has(key)) throw new Error("Duplicate model name " + card.name + ".");
      names.add(key);
      cards.push(card);
    } catch (error) {
      throw new Error("Line " + start + " · " + (error as Error).message);
    }
  }
  for (const [i, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.split(/;|\$|\/\//, 1)[0].trim();
    if (!line || line.startsWith("*")) continue;
    if (line.startsWith("+")) {
      if (!pending || !line.slice(1).trim()) throw new Error("Line " + (i + 1) + " · Invalid continuation.");
      pending += " " + line.slice(1).trim();
    } else {
      finish();
      start = i + 1;
      pending = line;
    }
    if (pending.length > 1024) throw new Error("Line " + start + " · Model card exceeds 1,024 characters.");
  }
  finish();
  if (!cards.length) throw new Error("No .model cards found.");
  return cards;
}
