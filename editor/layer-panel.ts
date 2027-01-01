import { renderIcons } from "./icons";
import type { EditHistory } from "./history";
import type { LayerStack } from "./layers";

export function installLayerPanel(stack: LayerStack, history: EditHistory, changed: (fit: boolean) => void,
  layerContents: () => string, reveal: () => void) {
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#" + id)!;
  const list = document.getElementById("layer-list")!;
  const picker = document.querySelector<HTMLSelectElement>("#plan-layer")!;
  const dialog = document.querySelector<HTMLDialogElement>("#layer-dialog")!;
  const input = document.querySelector<HTMLInputElement>("#new-name")!;
  const error = document.getElementById("name-error")!;
  const warning = document.getElementById("delete-warning")!;
  const current = button("current-layer");
  const isolateButton = button("isolate");
  const showButton = button("show-layers");
  const remove = button("delete-layer");
  let deleting = false;

  function focusActive() {
    list.querySelector<HTMLButtonElement>('[aria-current="true"]')!.focus();
  }

  function selectLayer(layer: typeof stack.active) {
    const refit = !stack.visible.includes(layer);
    stack.select(layer);
    render();
    changed(refit);
  }
  picker.onchange = () => {
    const layer = stack.layers.find(row => row.id === Number(picker.value));
    if (layer) selectLayer(layer);
  };

  function render() {
    const visible = new Set(stack.visible);
    const active = stack.active;
    const single = stack.layers.length === 1;
    const scroll = list.scrollTop;
    list.replaceChildren();
    picker.replaceChildren();
    for (const layer of [...stack.layers].reverse()) {
      const row = document.createElement("div");
      const select = document.createElement("button");
      const tag = document.createElement("b");
      const name = document.createElement("span");
      const eye = document.createElement("button");
      const shown = visible.has(layer);
      const suffix = !shown && !stack.isolated ? " (hidden)" : "";
      picker.add(new Option("L" + layer.id + " · " + layer.name + suffix, String(layer.id)));
      row.className = "layer-row";
      row.classList.toggle("muted", !shown);
      row.classList.toggle("active", layer === active);
      tag.textContent = "L" + layer.id;
      name.textContent = layer.name;
      select.append(tag, name);
      select.title = layer.name + " · Z = " + layer.z;
      select.setAttribute("aria-current", String(layer === active));
      select.onclick = () => {
        selectLayer(layer);
        focusActive();
      };
      eye.dataset.icon = shown ? "eye" : "hidden";
      eye.setAttribute("aria-label", (shown ? "Hide " : "Show ") + layer.name);
      eye.disabled = stack.isolated || (shown && visible.size === 1);
      eye.title = stack.isolated ? "Restore the stack to change visibility"
        : eye.disabled ? "Keep one layer visible" : eye.getAttribute("aria-label")!;
      eye.onclick = () => {
        stack.toggleVisibility(layer);
        render();
        changed(true);
        const next = button("visibility-" + layer.id);
        if (next.disabled) focusActive();
        else next.focus();
      };
      eye.id = "visibility-" + layer.id;
      row.append(select, eye);
      list.append(row);
    }
    renderIcons(list);
    picker.value = String(active.id);
    picker.title = active.name + " · Z = " + active.z;
    list.scrollTop = scroll;
    const activeRow = list.querySelector<HTMLElement>(".active")!;
    if (activeRow.offsetTop < scroll || activeRow.offsetTop + activeRow.offsetHeight > scroll + list.clientHeight) {
      list.scrollTop = activeRow.offsetTop;
    }
    isolateButton.disabled = single;
    isolateButton.setAttribute("aria-pressed", String(stack.isolated));
    isolateButton.textContent = stack.isolated ? "Restore" : "Isolate";
    showButton.disabled = visible.size === stack.layers.length;
    remove.disabled = single;
    remove.title = single ? "Keep one layer in the workspace" : "Delete active layer";
    current.querySelector("span")!.textContent = "L" + active.id + " · " + active.name;
    current.title = "Manage layers · " + active.name;
    current.setAttribute("aria-label", current.title);
    document.getElementById("layer-caption")!.textContent = stack.isolated ? "Isolated layer" : "Active layer";
    document.getElementById("layer-name")!.textContent = active.name;
    document.getElementById("layer-details")!.textContent =
      "Z = " + active.z + " · " + visible.size + " of " + stack.layers.length + " visible in 3D";
  }

  const add = { label: "Add layer", run() {
    reveal();
    history.edit("add layer", () => stack.add());
    render();
    changed(true);
  } };
  const manage = { label: "Manage layers", run() {
    reveal();
    focusActive();
  } };
  const isolate = { label: "Isolate layer", checked: () => stack.isolated,
    disabled: () => stack.layers.length === 1, run() {
      stack.toggleIsolation();
      render();
      changed(true);
    } };
  const showAll = { label: "Show all layers", disabled: () => showButton.disabled, run() {
    stack.showAll();
    render();
    changed(true);
  } };

  function edit(deleteMode: boolean) {
    deleting = deleteMode;
    error.textContent = "";
    input.removeAttribute("aria-invalid");
    document.getElementById("layer-title")!.textContent = deleting ? "Delete layer?" : "Rename layer";
    input.labels![0].hidden = input.hidden = deleting;
    input.disabled = deleting;
    input.value = stack.active.name;
    warning.hidden = !deleting;
    const contents = layerContents();
    warning.textContent = "Delete “" + stack.active.name + "”" +
      (contents ? " and " + contents : "") + "?";
    button("confirm-layer").textContent = deleting ? "Delete" : "Rename";
    button("confirm-layer").classList.toggle("danger", deleting);
    dialog.showModal();
    if (deleting) button("cancel-layer").focus();
    else input.select();
  }
  button("cancel-layer").onclick = () => dialog.close();
  document.getElementById("layer-form")!.onsubmit = event => {
    event.preventDefault();
    if (deleting) history.edit("delete L" + stack.active.id, () => stack.removeActive());
    else {
      const issue = history.edit("rename L" + stack.active.id, () => stack.rename(input.value));
      if (issue) {
        error.textContent = issue;
        input.setAttribute("aria-invalid", "true");
        input.focus();
        return;
      }
    }
    dialog.close();
    render();
    changed(deleting);
    focusActive();
  };
  current.onclick = manage.run;
  button("add-layer").onclick = add.run;
  isolateButton.onclick = isolate.run;
  showButton.onclick = showAll.run;
  button("rename-layer").onclick = () => edit(false);
  remove.onclick = () => edit(true);
  render();
  return { add, manage, isolate, showAll, selectLayer, render };
}
