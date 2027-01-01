import type { Layer, LayerStack } from "./layers";
import type { ViaContact } from "./vias";

export function installViaForm(stack: LayerStack) {
  const dialog = document.querySelector<HTMLDialogElement>("#via-dialog")!;
  const form = dialog.querySelector("form")!;
  const list = document.getElementById("via-layers")!;
  const error = document.getElementById("via-error")!;
  const confirm = document.querySelector<HTMLButtonElement>("#confirm-via")!;
  document.getElementById("cancel-via")!.onclick = () => dialog.close();

  return (apply: (layers: Layer[]) => string, original?: ViaContact) => {
    document.getElementById("via-title")!.textContent = original ? "Edit " + original.name : "Place via";
    confirm.textContent = original ? "Apply changes" : "Choose position";
    list.replaceChildren();
    const visible = stack.visible;
    const choices = stack.layers.map(layer => {
      const row = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.disabled = layer === stack.active;
      box.checked = original ? original.via.contacts.some(c => c.layer === layer) :
        box.disabled || stack.layers.length === 2;
      const name = document.createElement("span");
      name.textContent = "L" + layer.id + " · " + layer.name;
      const info = document.createElement("small");
      info.textContent = "Z " + layer.z + (box.disabled ? " · Active" : visible.includes(layer) ? "" : " · Hidden");
      row.append(box, name, info);
      list.prepend(row);
      return { layer, box };
    });
    const selected = () => choices.filter(c => c.box.checked).map(c => c.layer);
    function update() {
      const count = selected().length;
      error.textContent = "";
      confirm.disabled = count < 2;
      document.getElementById("via-summary")!.textContent = count < 2 ?
        "Choose at least one more layer." : count + " contacts at the same X and Y";
    }
    form.onchange = update;
    form.onsubmit = event => {
      event.preventDefault();
      if (confirm.disabled) return;
      const problem = apply(selected());
      if (problem) error.textContent = problem;
      else {
        dialog.close();
        document.getElementById("grid")!.focus({ preventScroll: true });
      }
    };
    update();
    dialog.showModal();
  };
}
