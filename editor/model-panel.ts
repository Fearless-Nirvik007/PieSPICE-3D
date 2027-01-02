import { semiconductorKind, type Semiconductor } from "./components";
import type { WorkspaceObjects } from "./objects";
import { family, maxLibraryBytes, modelLibrary, modelLine, parseModels, projectCards, type ModelCard } from "./spice-models";

export function installModelPanel(items: WorkspaceObjects, place: (type: Semiconductor, card: ModelCard) => void) {
  const element = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>("#models-" + id)!;
  const dialog = element<HTMLDialogElement>("dialog");
  const file = element<HTMLInputElement>("file");
  const source = element<HTMLTextAreaElement>("source");
  const library = element<HTMLSelectElement>("library");
  const selection = element<HTMLSelectElement>("select");
  const preview = element("preview");
  const status = element("status");
  const accept = element<HTMLButtonElement>("accept");
  const insert = element<HTMLButtonElement>("place");
  let presets: ModelCard[] = [];
  let generation = 0;

  function reset(message = "", invalid = false) {
    status.classList.toggle("invalid", invalid);
    status.textContent = message;
    preview.textContent = "";
    selection.replaceChildren();
    element("review").hidden = accept.disabled = insert.disabled = true;
  }
  function prepare(title: string, exporting: boolean) {
    generation++;
    reset();
    element("title").textContent = title;
    element("import").hidden = exporting;
    element("export").hidden = !exporting;
    insert.hidden = exporting;
    source.value = file.value = element("filename").textContent = "";
  }
  element("cancel").onclick = () => dialog.close();
  element("open").onclick = () => file.click();

  function openImport(type?: Semiconductor, apply?: (card: ModelCard) => void, notify?: (message: string) => void) {
    prepare(type ? "Import " + family(type) + " model" : "Import SPICE models", false);
    insert.hidden = !!type;
    accept.textContent = type ? "Use model" : "Import models";
    element("selection").textContent = type ? "Choose matching model" : "Review or place a model";
    element("note").textContent = type
      ? "Copy only the selected coefficients into this form. Review them before saving."
      : "Import replaces the session’s presets. Existing devices stay unchanged. Keep your file for future sessions.";
    let cards: ModelCard[] = [];
    const selected = () => cards[selection.selectedIndex];
    selection.onchange = () => { preview.textContent = modelLine(selected()); };
    function review() {
      reset();
      if (!source.value.trim()) return;
      try {
        const parsed = parseModels(source.value);
        cards = type ? parsed.filter(card => card.type === type) : parsed;
        if (!cards.length) throw new Error("No matching " + family(type!) + " models found.");
        status.textContent = parsed.length + " valid model" + (parsed.length === 1 ? "" : "s") +
          (type ? " · " + cards.length + " matching" : "");
        for (const card of cards) selection.add(new Option(card.name + " · " + family(card.type), card.name));
        preview.textContent = modelLine(selected());
        element("review").hidden = accept.disabled = insert.disabled = false;
      } catch (error) { reset((error as Error).message, true); }
    }
    source.oninput = () => {
      generation++;
      element("filename").textContent = "";
      review();
    };
    file.onchange = async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      const ticket = ++generation;
      file.value = source.value = "";
      element("filename").textContent = chosen.name;
      reset("Reading file…");
      if (chosen.size > maxLibraryBytes) return reset("Model libraries are limited to 256 KiB.", true);
      try {
        const bytes = await chosen.arrayBuffer();
        if (ticket !== generation || !dialog.open) return;
        source.value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (!source.value.trim()) return reset("No .model cards found.", true);
        review();
      } catch {
        if (ticket === generation && dialog.open) reset("Could not read a UTF-8 text file.", true);
      }
    };
    accept.onclick = () => {
      dialog.close();
      if (apply) apply(selected());
      else {
        presets = cards;
        notify?.("Imported " + cards.length + " model" + (cards.length === 1 ? "" : "s") + " · Choose a preset when placing or editing a device");
      }
    };
    insert.onclick = () => {
      presets = cards;
      dialog.close();
      place(selected().type, selected());
    };
    dialog.showModal();
  }

  function openExport() {
    prepare("Export SPICE models", true);
    element("selection").textContent = "Models to export";
    element("note").textContent = "The preview shows the exact library text. Source comments and formatting are omitted.";
    accept.textContent = "Download .lib";
    const project = projectCards(items.snapshot());
    library.replaceChildren();
    if (project.length) library.add(new Option("Project devices · all layers", "project"));
    if (presets.length) library.add(new Option("Imported presets · this session", "presets"));
    function review() {
      const cards = library.value === "project" ? project : presets;
      const chosen = selection.value ? cards.filter(c => c.name === selection.value) : cards;
      try {
        preview.textContent = modelLibrary(chosen);
        status.textContent = chosen.length + " model" + (chosen.length === 1 ? "" : "s") + " ready";
        status.classList.remove("invalid");
        accept.disabled = false;
      } catch (error) {
        status.textContent = (error as Error).message;
        status.classList.add("invalid");
        preview.textContent = "";
        accept.disabled = true;
      }
    }
    function refresh() {
      selection.replaceChildren(new Option("All models", ""));
      const cards = library.value === "project" ? project : presets;
      for (const card of cards) selection.add(new Option(card.name + " · " + family(card.type), card.name));
      element("review").hidden = false;
      review();
    }
    library.onchange = refresh;
    selection.onchange = review;
    refresh();
    accept.onclick = () => {
      const link = document.createElement("a");
      link.download = "PieSPICE-models.lib";
      link.href = URL.createObjectURL(new Blob([preview.textContent!], { type: "text/plain" }));
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      dialog.close();
    };
    dialog.showModal();
  }
  return {
    openImport,
    presets: (type: Semiconductor) => presets.filter(card => card.type === type),
    commands: (notify: (message: string) => void) => [
      { label: "Import SPICE models", run: () => openImport(undefined, undefined, notify) },
      { label: "Export SPICE models", run: openExport,
        disabled: () => !presets.length && !items.snapshot().components.some(part => semiconductorKind(part.kind)) },
    ],
  };
}
