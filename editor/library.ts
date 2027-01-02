import catalog from "../models/components.json" with { type: "json" };
import { definitions, partName, type ComponentType } from "./components";
import type { Command } from "./menus";

type Part = typeof catalog.components[number];
type SymbolDrawing = { path: string; pins: [number, number][] };
function controlled(voltage: boolean, sensePins: boolean): SymbolDrawing {
  const pins: SymbolDrawing["pins"] = [[30, 48], [230, 48]];
  if (sensePins) pins.push([130, 86], [130, 10]);
  const path = "M34 48H97L130 22L163 48L130 74L97 48M163 48H226" +
    (voltage ? "M114 48h10m-5-5v10M136 48h10" : "M115 48h28m-8-7 8 7-8 7") +
    (sensePins ? "M130 14V22M130 74V82" : "");
  return { path, pins };
}

function transistor(mos: boolean, p: boolean): SymbolDrawing {
  const path = mos ?
    "M130 14V30H120M130 82V66H120M118 25V37M118 42V54M118 59V71M110 26V70M34 48H110M120 48H226" +
      (p ? "M134 42L144 48L134 54" : "M134 42L124 48L134 54") :
    "M130 14V26L110 40M130 82V70L110 56M110 30V66M34 48H110" +
      (p ? "M122 56L112 57L116 67" : "M124 59L128 69L118 69");
  const pins: SymbolDrawing["pins"] = [[130, 10], [30, 48], [130, 86]];
  if (mos) pins.push([230, 48]);
  return { path, pins };
}

const drawings: Record<string, SymbolDrawing> = {
  resistor: {
    path: "M34 48H76l9-16 18 32 18-32 18 32 18-32 18 32 9-16H226",
    pins: [[30, 48], [230, 48]],
  },
  capacitor: {
    path: "M34 48H121M121 21V75M139 21V75M139 48H226",
    pins: [[30, 48], [230, 48]],
  },
  inductor: {
    path: "M34 48H74a14 20 0 0 1 28 0a14 20 0 0 1 28 0a14 20 0 0 1 28 0a14 20 0 0 1 28 0H226",
    pins: [[30, 48], [230, 48]],
  },
  source: {
    path: "M34 48H99M161 48H226M99 48a31 31 0 1 0 62 0a31 31 0 1 0-62 0M110 48h12m-6-6v12M138 48h12",
    pins: [[30, 48], [230, 48]],
  },
  current: {
    path: "M34 48H99M161 48H226M99 48a31 31 0 1 0 62 0a31 31 0 1 0-62 0M112 48h36m-10-9 10 9-10 9",
    pins: [[30, 48], [230, 48]],
  },
  vcvs: controlled(true, true),
  vccs: controlled(false, true),
  cccs: controlled(false, false),
  ccvs: controlled(true, false),
  diode: {
    path: "M34 48H108M108 24V72L152 48ZM152 24V72M152 48H226",
    pins: [[30, 48], [230, 48]],
  },
  npn: transistor(false, false),
  pnp: transistor(false, true),
  nmos: transistor(true, false),
  pmos: transistor(true, true),
  ground: {
    path: "M130 24V52M98 52H162M110 63H150M122 74H138",
    pins: [[130, 20]],
  },
};

const byId = (id: string) => document.getElementById(id)!;
const unitLabel = (unit: string) => unit === "ohm" ? "Ω" : unit === "1" ? "unitless" : unit;

function drawSymbol(part: Part) {
  const ns = "http://www.w3.org/2000/svg";
  const drawing = drawings[part.symbol];
  byId("part-symbol").setAttribute("d", drawing.path);
  const pins = byId("part-pins");
  pins.replaceChildren();
  drawing.pins.forEach(([x, y], i) => {
    const circle = document.createElementNS(ns, "circle");
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
    circle.setAttribute("r", "4");
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", String(y !== 48 ? x + 20 : x));
    label.setAttribute("y", String(y !== 48 ? y + 5 : y - 14));
    label.textContent = part.terminals[i];
    pins.append(circle, label);
  });
}

function showDetails(part: Part, command?: Command) {
  const place = byId("place-component");
  place.hidden = !command;
  byId("preview-only").hidden = !!command;
  place.querySelector("span")!.textContent = "Place " + partName(part.name);
  place.onclick = () => {
    document.querySelector<HTMLDialogElement>("#part-dialog")!.close();
    command?.run();
  };
  byId("part-title").textContent = part.name;
  byId("part-category").textContent = part.category;
  drawSymbol(part);
  byId("part-equation").textContent = part.equation;
  byId("part-description").textContent = part.description;
  byId("part-prefix").textContent = part.prefix;
  byId("part-order").textContent = part.terminals.join(" → ");
  byId("part-input").textContent = part.parameters.map(p => {
    const range = p.domain === "positive" ? "greater than 0" : "any finite value";
    return p.label + " (" + unitLabel(p.unit) + "), " + range;
  }).join(" · ") || "None";
  document.querySelector<HTMLDialogElement>("#part-dialog")!.showModal();
}

export function installLibrary(reveal: () => void, place: (type: ComponentType) => void) {
  const commands = new Map<string, Command>();
  for (const type of Object.keys(definitions) as ComponentType[]) {
    const part = definitions[type];
    commands.set(part.kind, { label: part.name, run: () => place(type) });
  }
  const search = document.querySelector<HTMLInputElement>("#part-search")!;
  const list = byId("part-list");
  const entries = catalog.components.map(part => {
    const button = document.createElement("button");
    button.dataset.icon = part.symbol;
    button.textContent = part.name;
    button.title = "View " + partName(part.name) + " details";
    button.setAttribute("aria-haspopup", "dialog");
    const prefix = document.createElement("small");
    prefix.textContent = part.prefix;
    prefix.setAttribute("aria-hidden", "true");
    button.append(prefix);
    button.onclick = () => showDetails(part, commands.get(part.kind));
    list.append(button);

    const fullName = ["Controlled sources", "Semiconductors"].includes(part.category) ? part.description.split(".")[0].replaceAll("-", " ") : "";
    const terms = [part.name, part.prefix, part.category, fullName, ...part.parameters.flatMap(p =>
      [p.name, p.label, p.unit, unitLabel(p.unit)])].join(" ").toLowerCase();
    return { button, terms, prefix: part.prefix.toLowerCase() };
  });

  function filter() {
    const query = search.value.trim().toLowerCase();
    const exact = entries.some(entry => entry.prefix === query);
    for (const entry of entries) {
      entry.button.hidden = exact ? entry.prefix !== query :
        !query.split(/\s+/).every(word => entry.terms.includes(word));
    }
    const count = entries.filter(entry => !entry.button.hidden).length;
    byId("part-status").textContent = count ? "Open a part for details" : "No matching parts";
  }
  search.oninput = filter;
  search.onkeydown = event => {
    if (event.key === "Enter") {
      event.preventDefault();
      entries.find(entry => !entry.button.hidden)?.button.click();
    } else if (event.key === "Escape") {
      event.preventDefault();
      search.value = "";
      filter();
    }
  };
  filter();

  return {
    commands: catalog.components.map(part => commands.get(part.kind) ?? part.name),
    browse: { label: "Component library", run() {
      reveal();
      search.focus();
      search.select();
    } },
  };
}
