import type { GridPoint } from "./coordinates";
import { wireLabel, type Wire } from "./wires";

export function chooseJunctionWires(point: GridPoint, wires: Wire[], apply: (selected: Wire[]) => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#junction-dialog")!;
  const form = dialog.querySelector("form")!;
  const list = document.getElementById("junction-wires")!;
  const confirm = document.querySelector<HTMLButtonElement>("#join-wires")!;
  document.getElementById("junction-title")!.textContent = "Junction at (" + point.x + ", " + point.y + ")";
  list.replaceChildren();
  const choices = wires.map(wire => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = wires.length === 1;
    label.append(input, wire.name + " · " + wireLabel(wire));
    list.append(label);
    return { wire, input };
  });
  function update() {
    confirm.disabled = !choices.some(c => c.input.checked);
  }
  update();
  form.onchange = update;
  form.onsubmit = event => {
    event.preventDefault();
    if (confirm.disabled) return;
    dialog.close();
    apply(choices.filter(c => c.input.checked).map(c => c.wire));
  };
  document.getElementById("cancel-junction")!.onclick = () => dialog.close();
  dialog.showModal();
}
