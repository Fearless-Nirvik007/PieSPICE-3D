import type { WorkspaceObjects } from "./objects";
import {
  definitions, parsePassive, parseVoltage, valuedComponent, valueSI, validReference,
  type Component, type ComponentType, type ComponentValues,
} from "./components";

const help = {
  resistor: "Enter ohms or a multiplier. Use m for milli, k for kilo and Meg or MΩ for mega.",
  capacitor: "Enter farads, e.g. 100 nF or 1u. At steady DC the capacitor is open.",
  inductor: "Enter henries, e.g. 2.2 mH or 10u. At steady DC the inductor is a short.",
  source: "V(+) − V(−) in volts. Enter a signed DC value, such as −0.2 V, 0 or 200 mV.",
  ground: "Pin 0 is the voltage reference. Place it at any grid point on the active layer.",
};

export function installComponentForm(items: WorkspaceObjects) {
  const dialog = document.querySelector<HTMLDialogElement>("#component-dialog")!;
  const form = dialog.querySelector("form")!;
  const name = dialog.querySelector<HTMLInputElement>("#component-name")!;
  const value = dialog.querySelector<HTMLInputElement>("#component-value")!;
  const error = document.getElementById("component-error")!;
  const preview = document.getElementById("si-value")!;
  const confirm = document.getElementById("confirm-component")!;
  document.getElementById("cancel-component")!.onclick = () => dialog.close();

  function reject(field: HTMLInputElement, message: string) {
    error.textContent = message;
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }

  return (type: ComponentType, apply: (result: ComponentValues) => void, original?: Component) => {
    const { prefix, parameters, name: title } = definitions[type];
    const parse = (text: string) => type === "source" ? parseVoltage(text) :
      type === "ground" ? "" : parsePassive(type, text);
    const ground = type === "ground";
    document.getElementById("component-title")!.textContent = original ? "Edit " + original.name : "Place " + title.toLowerCase();
    confirm.textContent = original ? "Apply changes" : "Choose position";
    name.value = original?.name ?? items.nextReference(prefix);
    value.disabled = value.hidden = value.labels![0].hidden = preview.hidden = ground;
    value.labels![0].textContent = parameters[0]?.label ?? "";
    value.placeholder = type === "source" ? "e.g. 200 mV" :
      type === "capacitor" ? "e.g. 100 nF" : type === "inductor" ? "e.g. 2.2 mH" : "e.g. 4.7k";
    value.value = original && original.type !== "ground" ? String(valueSI(original)) : "";
    document.getElementById("value-help")!.textContent = help[type];

    function update() {
      const number = ground ? null : parse(value.value);
      preview.textContent = typeof number === "number" ? number + " " + (type === "resistor" ? "Ω" : parameters[0].unit) : "";
      error.textContent = "";
      name.removeAttribute("aria-invalid");
      value.removeAttribute("aria-invalid");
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
        result = valuedComponent(type, reference, number);
      }
      dialog.close();
      apply(result);
    };
    dialog.showModal();
    (ground ? name : value).select();
  };
}
