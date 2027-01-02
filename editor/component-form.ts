import type { installModelPanel } from "./model-panel";
import { geometry, type ModelCard } from "./spice-models";
import type { WorkspaceObjects } from "./objects";
import {
  definitions, isSemiconductor, parseModelValue, partName, parsePassive, parseSourceValue, parseVoltage, valuedComponent, valueSI, validReference,
  type Component, type ComponentType, type ComponentValues,
} from "./components";

const help = {
  resistor: "Enter ohms or a multiplier. Use m for milli, k for kilo and Meg or MΩ for mega.",
  capacitor: "Enter farads, e.g. 100 nF or 1u. At steady DC the capacitor is open.",
  inductor: "Enter henries, e.g. 2.2 mH or 10u. At steady DC the inductor is a short.",
  source: "V(+) − V(−) in volts. Enter a signed DC value, such as −0.2 V, 0 or 200 mV.",
  current: "Enter amperes, e.g. 2 mA. Positive current flows from + to − along the arrow.",
  vcvs: "Voltage gain in V/V. Wire C+ and C− to sense the controlling voltage.",
  vccs: "Transconductance in siemens, e.g. 2 mS. Output current = gain × [V(C+) − V(C−)].",
  cccs: "Current gain in A/A. Sense the current entering the selected voltage source’s + pin.",
  ccvs: "Transresistance in ohms, e.g. 1k. Sense the current entering the selected voltage source’s + pin.",
  ground: "Pin 0 is the voltage reference. Place it at any grid point on the active layer.",
};

const illustrative = {
  diode: ["1e-14", "1"], npn: ["1e-15", "100"], pnp: ["1e-15", "100"],
  nmos: ["0.5", "100u", "10u", "1u"], pmos: ["-0.5", "100u", "10u", "1u"],
};

export function installComponentForm(items: WorkspaceObjects, models: ReturnType<typeof installModelPanel>) {
  const dialog = document.querySelector<HTMLDialogElement>("#component-dialog")!;
  const form = dialog.querySelector("form")!;
  const name = dialog.querySelector<HTMLInputElement>("#component-name")!;
  const value = dialog.querySelector<HTMLInputElement>("#component-value")!;
  const control = dialog.querySelector<HTMLSelectElement>("#control-source")!;
  const fields = dialog.querySelector<HTMLFieldSetElement>("#model-fields")!;
  const error = document.getElementById("component-error")!;
  const preview = document.getElementById("si-value")!;
  const confirm = document.getElementById("confirm-component")!;
  document.getElementById("cancel-component")!.onclick = () => dialog.close();

  function reject(field: HTMLInputElement | HTMLSelectElement, message: string) {
    error.textContent = message;
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }

  return (type: ComponentType, apply: (result: ComponentValues) => void, original?: Component, preset?: ModelCard) => {
    const { prefix, parameters, name: title } = definitions[type];
    const parse = (text: string) => type === "source" ? parseVoltage(text) :
      type === "ground" || isSemiconductor(type) ? "" : type === "resistor" || type === "capacitor" || type === "inductor" ?
        parsePassive(type, text) : parseSourceValue(type, text);
    const linked = type === "cccs" || type === "ccvs";
    control.hidden = control.disabled = control.labels![0].hidden = !linked;
    control.replaceChildren();
    if (linked) {
      const sources = items.voltageSources;
      control.add(new Option(sources.length ? "Select voltage source" : "Place a voltage source first", ""));
      for (const source of sources) control.add(new Option(source.name + " · " + source.layer.name, source.id));
      control.value = original && "controlId" in original ? original.controlId ?? "" : "";
    }
    const unit = parameters[0]?.unit;
    const suffix = unit === "ohm" ? " Ω" : unit === "1" ? "" : " " + unit;
    const ground = type === "ground";
    fields.replaceChildren();
    fields.hidden = !isSemiconductor(type);
    const inputs: HTMLInputElement[] = [];
    if (isSemiconductor(type)) {
      const example = document.createElement("button");
      example.type = "button";
      example.textContent = "Load illustrative values";
      const load = document.createElement("button");
      load.type = "button";
      load.textContent = "Import model";
      const actions = document.createElement("section");
      actions.className = "preset-actions";
      actions.append(load, example);
      fields.append(actions);
      const choices = document.createElement("select");
      choices.id = "model-preset";
      choices.setAttribute("aria-label", "Imported model");
      const cards = models.presets(type);
      choices.add(new Option("Choose imported model…", ""));
      for (const card of cards) choices.add(new Option(card.name, card.name));
      if (cards.length) fields.append(choices);
      for (const [i, rule] of parameters.entries()) {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.id = label.htmlFor = "model-" + rule.name;
        label.textContent = rule.label + " · " + rule.name.toUpperCase() + (rule.unit === "1" ? "" : " (" + rule.unit + ")");
        input.placeholder = "e.g. " + illustrative[type][i];
        input.autocomplete = "off";
        input.setAttribute("aria-describedby", "component-error value-help");
        if (original && "model" in original) input.value = String(original.model[i]);
        fields.append(label, input);
        if (!geometry(rule.name)) input.oninput = () => { choices.value = ""; };
        inputs.push(input);
      }
      const use = (card: ModelCard) => {
        choices.value = cards.includes(card) ? card.name : "";
        let index = 0;
        parameters.forEach((rule, i) => {
          if (!geometry(rule.name)) inputs[i].value = String(card.values[index++]);
        });
        update();
      };
      load.onclick = () => models.openImport(type, use);
      choices.onchange = () => {
        if (choices.selectedIndex > 0) use(cards[choices.selectedIndex - 1]);
      };
      if (preset) use(preset);
      example.onclick = () => {
        choices.value = "";
        inputs.forEach((input, i) => input.value = illustrative[type][i]);
        update();
      };
    }
    document.getElementById("component-title")!.textContent = original ? "Edit " + original.name : "Place " + partName(title);
    confirm.textContent = original ? "Apply changes" : "Choose position";
    name.value = original?.name ?? items.nextReference(prefix);
    value.disabled = value.hidden = value.labels![0].hidden = ground || isSemiconductor(type);
    preview.hidden = ground;
    value.labels![0].textContent = parameters[0]?.label ?? "";
    value.placeholder = type === "source" ? "e.g. 200 mV" :
      type === "capacitor" ? "e.g. 100 nF" : type === "inductor" ? "e.g. 2.2 mH" :
      type === "current" ? "e.g. 2 mA" : type === "vccs" ? "e.g. 2 mS" : unit === "1" ? "e.g. −2" : "e.g. 4.7k";
    value.value = original && original.type !== "ground" && !("model" in original) ? String(valueSI(original)) : "";
    document.getElementById("value-help")!.textContent = isSemiconductor(type) ?
      definitions[type].description + " Verify coefficients at 27 °C. Use SI values or prefixes such as µ and n." : help[type];

    function update() {
      const number = ground ? null : parse(value.value);
      preview.textContent = typeof number === "number" ? number + suffix : "";
      if (inputs.length) {
        preview.textContent = inputs.flatMap((input, i) => {
          input.removeAttribute("aria-invalid");
          const rule = parameters[i];
          const parsed = parseModelValue(input.value, rule);
          return typeof parsed === "number" ? [rule.name.toUpperCase() + "=" + parsed] : [];
        }).join(" · ");
      }
      error.textContent = "";
      name.removeAttribute("aria-invalid");
      value.removeAttribute("aria-invalid");
      control.removeAttribute("aria-invalid");
    }
    form.oninput = update;
    update();
    form.onsubmit = event => {
      event.preventDefault();
      const reference = name.value.trim();
      if (!validReference(reference, prefix)) {
        return reject(name, "Start with " + prefix + " followed by letters, digits or underscores. Use up to 24 characters.");
      }
      if (items.referenceTaken(reference, original)) return reject(name, "This reference is already in use.");
      let result: ComponentValues;
      if (type === "ground") result = { type, name: reference };
      else if (isSemiconductor(type)) {
        const model: number[] = [];
        for (const [i, input] of inputs.entries()) {
          const parsed = parseModelValue(input.value, parameters[i]);
          if (typeof parsed === "string") return reject(input, parsed);
          model.push(parsed);
        }
        const unchanged = original && "model" in original && model.every((v, i) => v === original.model[i]);
        result = { type, name: reference, model: unchanged ? original.model : model };
      } else {
        const number = parse(value.value);
        if (typeof number === "string") return reject(value, number);
        if (linked && !control.value) {
          return reject(control, "Choose a voltage source. A 0 V source in series can sense a branch current.");
        }
        result = valuedComponent(type, reference, number, control.value || undefined);
      }
      dialog.close();
      apply(result);
    };
    dialog.showModal();
    (ground ? name : inputs[0] ?? value).select();
  };
}
