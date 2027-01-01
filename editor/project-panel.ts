import type { installGrid } from "./grid";
import type { LayerStack } from "./layers";
import { blankProject, prepareProject, projectData, validName } from "./project";
import { maxProjectBytes } from "./project-format";

export function installProjects(stack: LayerStack, grid: ReturnType<typeof installGrid>,
  renderLayers: () => void, notify: (message: string) => void) {
  const { items, history, nets } = grid.objects;
  const byId = (id: string) => document.getElementById(id)!;
  const picker = document.querySelector<HTMLInputElement>("#open-project")!;
  const modal = document.querySelector<HTMLDialogElement>("#project-dialog")!;
  const input = document.querySelector<HTMLInputElement>("#project-title")!;
  const form = document.querySelector<HTMLFormElement>("#project-form")!;
  const cancel = byId("project-cancel");
  const confirm = byId("project-confirm");
  const error = byId("project-error");
  let request = 0;
  let name = "Untitled";
  let named = false;
  let dirty = false;

  // Show drawing changes relative to the last open or download request.
  // Navigation and increasing label counters alone are not edits.
  function contents() {
    const { order, markers, junctions, vias, routes } = items.drawing();
    return JSON.stringify([items.snapshot(), order, markers, junctions, vias, routes]);
  }
  let baseline = contents();
  function update() {
    dirty = contents() !== baseline;
    document.title = (dirty ? "* " : "") + name + " · PieSPICE 3D";
    byId("project-name").textContent = name;
    byId("project").title = "Save " + name + " (Ctrl+S)" + (dirty ? " · Unsaved edits" : "");
    byId("unsaved").hidden = !dirty;
  }
  window.addEventListener("beforeunload", event => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = true;
  });

  function show(title: string, info: string, action = "", submit?: () => void, naming = false) {
    request++;
    byId("project-heading").textContent = title;
    byId("project-info").textContent = info;
    byId("project-fields").hidden = input.disabled = !naming;
    input.removeAttribute("aria-invalid");
    error.textContent = "";
    confirm.hidden = !submit;
    confirm.textContent = action;
    cancel.textContent = submit ? "Cancel" : "Close";
    cancel.onclick = () => modal.close();
    form.onsubmit = event => {
      event.preventDefault();
      submit?.();
    };
    if (!modal.open) modal.showModal();
    if (naming) input.select();
    else cancel.focus();
  }
  function failed(title: string, cause: unknown) {
    show(title, (cause instanceof Error ? cause.message : "File error.") + " Your drawing is unchanged.");
  }

  function download(title: string) {
    try {
      const data = projectData(title, stack, items, grid.workspace());
      let source = JSON.stringify(data, null, 2) + "\n";
      if (new TextEncoder().encode(source).length > maxProjectBytes) source = JSON.stringify(data);
      prepareProject(source); // Never offer a copy that this build cannot read.
      const url = URL.createObjectURL(new Blob([source], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = title + ".piespice.json";
      try { link.click(); }
      finally { window.setTimeout(() => URL.revokeObjectURL(url), 60000); }
      modal.close();
      name = title;
      named = true;
      baseline = contents();
      update();
      notify("Copy requested · Check downloads");
    } catch (cause) {
      failed("Could not save project", cause);
    }
  }

  function saveAs() {
    input.value = name;
    show("Save project as", "Download a .piespice.json copy with every layer, committed drawing and both views. " +
      "Check your browser downloads before closing.", "Download copy", () => {
      const title = input.value.trim();
      if (!validName(title)) {
        error.textContent = "Choose a valid file name of up to 80 characters without path or reserved symbols.";
        input.setAttribute("aria-invalid", "true");
        input.focus();
        return;
      }
      download(title);
    }, true);
  }

  function replace(project: ReturnType<typeof prepareProject>, creating: boolean) {
    function install() {
      modal.close();
      project.install(stack, items);
      name = project.name;
      named = !creating;
      baseline = contents();
      history.clear();
      renderLayers();
      grid.objects.layersChanged();
      nets.trace("");
      grid.restore(project.view);
      byId("grid").focus({ preventScroll: true });
      notify(creating ? "New project" : "Opened · " + name);
    }
    if (!dirty) return install();
    show("Discard unsaved edits?", "Replacing “" + name + "” clears its drawing and undo history. " +
      "Cancel to save a copy first.", creating ? "Start new project" : "Open “" + project.name + "”", install);
  }

  picker.onchange = async () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    show("Opening project", "Checking project data…");
    const current = request;
    try {
      if (file.size > maxProjectBytes) throw new Error("Project exceeds 10 MiB.");
      const bytes = await file.arrayBuffer();
      if (!modal.open || request !== current) return;
      const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      replace(prepareProject(source), false);
    } catch (cause) {
      if (modal.open && current === request) failed("Could not open project", cause);
    }
  };

  const create = { label: "New project", run: () => replace(prepareProject(JSON.stringify(blankProject())), true) };
  const open = { label: "Open project", key: "Ctrl+O", run: () => picker.click() };
  const save = { label: "Save", key: "Ctrl+S", run: () => named ? download(name) : saveAs() };
  const copy = { label: "Save as", key: "Ctrl+Shift+S", run: saveAs };
  byId("project").onclick = save.run;
  return { commands: [create, open, save, copy], open, save, copy, update };
}
