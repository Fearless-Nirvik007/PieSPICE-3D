import type { WorkspaceObjects } from "./objects";
import { parseResistance, type Resistor, type ResistorValues } from "./resistors";

export function installResistorForm(items: WorkspaceObjects) {
  const dialog = document.querySelector<HTMLDialogElement>("#resistor-dialog")!;
  const form = dialog.querySelector("form")!;
  const name = dialog.querySelector<HTMLInputElement>("#resistor-name")!;
  const value = dialog.querySelector<HTMLInputElement>("#resistance")!;
  const error = document.getElementById("resistor-error")!;
  const preview = document.getElementById("ohms")!;
  const confirm = document.getElementById("confirm-resistor")!;

  function update() {
    const ohms = parseResistance(value.value);
    preview.textContent = typeof ohms === "number" ? ohms + " Ω" : "";
    error.textContent = "";
    name.removeAttribute("aria-invalid");
    value.removeAttribute("aria-invalid");
  }
  form.oninput = update;
  document.getElementById("cancel-resistor")!.onclick = () => dialog.close();

  function reject(field: HTMLInputElement, message: string) {
    error.textContent = message;
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }

  return (apply: (result: ResistorValues) => void, original?: Resistor) => {
    document.getElementById("resistor-title")!.textContent = original ? "Edit " + original.name : "Place resistor";
    confirm.textContent = original ? "Apply changes" : "Choose position";
    name.value = original?.name ?? items.nextReference();
    value.value = original ? String(original.ohms) : "";
    update();
    form.onsubmit = event => {
      event.preventDefault();
      const reference = name.value.trim();
      if (!/^R[a-z0-9_]{1,23}$/i.test(reference)) {
        return reject(name, "Start with R followed by 1–23 letters, digits or underscores.");
      }
      if (items.referenceTaken(reference, original)) return reject(name, "This reference is already in use.");
      const ohms = parseResistance(value.value);
      if (typeof ohms === "string") return reject(value, ohms);
      dialog.close();
      apply({ name: reference, ohms });
    };
    dialog.showModal();
    value.select();
  };
}
