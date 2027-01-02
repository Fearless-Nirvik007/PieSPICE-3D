import type { WorkspaceObjects } from "./objects";
import {
  definitions, partName, parsePassive, parseSourceValue, parseVoltage, valuedComponent, valueSI, validReference,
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

export function installComponentForm(items: WorkspaceObjects) {
  const dialog = document.querySelector<HTMLDialogElement>("#component-dialog")!;
  const form = dialog.querySelector("form")!;
  const name = dialog.querySelector<HTMLInputElement>("#component-name")!;
  const value = dialog.querySelector<HTMLInputElement>("#component-value")!;
  const control = dialog.querySelector<HTMLSelectElement>("#control-source")!;
  const error = document.getElementById("component-error")!;
  const preview = document.getElementById("si-value")!;
  const confirm = document.getElementById("confirm-component")!;
  document.getElementById("cancel-component")!.onclick = () => dialog.close();

  function reject(field: HTMLInputElement | HTMLSelectElement, message: string) {
    error.textContent = message;
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }

  return (type: ComponentType, apply: (result: ComponentValues) => void, original?: Component) => {
    const { prefix, parameters, name: title } = definitions[type];
    const parse = (text: string) => type === "source" ? parseVoltage(text) :
      type === "ground" ? "" : type === "resistor" || type === "capacitor" || type === "inductor" ?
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
    document.getElementById("component-title")!.textContent = original ? "Edit " + original.name : "Place " + partName(title);
    confirm.textContent = original ? "Apply changes" : "Choose position";
    name.value = original?.name ?? items.nextReference(prefix);
    value.disabled = value.hidden = value.labels![0].hidden = preview.hidden = ground;
    value.labels![0].textContent = parameters[0]?.label ?? "";
    value.placeholder = type === "source" ? "e.g. 200 mV" :
      type === "capacitor" ? "e.g. 100 nF" : type === "inductor" ? "e.g. 2.2 mH" :
      type === "current" ? "e.g. 2 mA" : type === "vccs" ? "e.g. 2 mS" : unit === "1" ? "e.g. −2" : "e.g. 4.7k";
    value.value = original && original.type !== "ground" ? String(valueSI(original)) : "";
    document.getElementById("value-help")!.textContent = help[type];

    function update() {
      const number = ground ? null : parse(value.value);
      preview.textContent = typeof number === "number" ? number + suffix : "";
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
      else {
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
    (ground ? name : value).select();
  };
}
