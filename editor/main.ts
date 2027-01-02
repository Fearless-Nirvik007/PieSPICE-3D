import { installSolver } from "./solver-panel";
import { installProjects } from "./project-panel";
import { renderIcons } from "./icons";
import { installLibrary } from "./library";
import { installGrid } from "./grid";
import { LayerStack } from "./layers";
import { installLayerPanel } from "./layer-panel";
import { installMenus, type Command } from "./menus";

const byId = (id: string) => document.getElementById(id)!;
const panels = [...document.querySelectorAll<HTMLButtonElement>("[data-panel]")];
const dialog = document.querySelector<HTMLDialogElement>('dialog[aria-labelledby="heading"]')!;
const storageKey = "piespice.layout.v1";
const hidden = new Set<string>();
let focusing = false;

try {
  const stored = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  for (const button of panels) {
    const id = button.dataset.panel!;
    if (Array.isArray(stored) && stored.includes(id)) hidden.add(id);
  }
} catch {
  // Private browsing, file URLs or damaged preferences can leave storage unavailable.
}

function refresh() {
  for (const button of panels) {
    const id = button.dataset.panel!;
    const visible = !focusing && !hidden.has(id);
    byId(id).hidden = !visible;
    button.setAttribute("aria-controls", id);
    button.setAttribute("aria-pressed", String(visible));
    button.title = (visible ? "Hide " : "Show ") + button.getAttribute("aria-label");
  }
  byId("focus").setAttribute("aria-pressed", String(focusing));
  byId("focus").title = (focusing ? "Exit focus mode" : "Focus mode") + " (Shift+F)";
  byId("notice").textContent = focusing ? "Focus mode · Esc to exit" : "Development build";
}

function saveLayout() {
  focusing = false;
  refresh();
  try {
    localStorage.setItem(storageKey, JSON.stringify([...hidden]));
  } catch {
    byId("notice").textContent = "Layout saved for this session only";
  }
}

const panelCommands = panels.map(button => {
  const id = button.dataset.panel!;
  const command = {
    label: button.getAttribute("aria-label")!,
    checked: () => !byId(id).hidden,
    run() {
      if (byId(id).hidden) hidden.delete(id);
      else hidden.add(id);
      saveLayout();
      if (!byId(id).hidden) byId(id).scrollIntoView({ block: "nearest" });
    },
  };
  button.onclick = command.run;
  return command;
});

const focusMode = {
  label: "Focus mode", key: "Shift+F", checked: () => focusing,
  run() {
    focusing = !focusing;
    refresh();
  },
};
byId("focus").onclick = focusMode.run;

const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const views = [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
function selectTab(tab: HTMLButtonElement) {
  for (const item of tabs) {
    item.tabIndex = item === tab ? 0 : -1;
    item.setAttribute("aria-selected", String(item === tab));
  }
  for (const view of views) view.hidden = view.getAttribute("aria-labelledby") !== tab.id;
  if (tab.id === "netlist") grid.objects.netlist.open();
  if (tab.id === "checks") grid.objects.checks.open(locate);
}

function locate(layerId: number, endpoint: string) {
  const layer = stack.layers.find(row => row.id === layerId);
  if (!layer) return;
  layers.selectLayer(layer);
  grid.fit();
  grid.objects.locate(endpoint);
}
tabs.forEach((tab, index) => {
  const view = views.find(view => view.getAttribute("aria-labelledby") === tab.id)!;
  view.id = tab.id + "-view";
  tab.setAttribute("aria-controls", view.id);
  tab.onclick = () => selectTab(tab);
  tab.onkeydown = event => {
    const next: Record<string, number> = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1,
    };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    const target = tabs[next[event.key]];
    selectTab(target);
    target.focus();
  };
});
function showOutput(id: string) {
  hidden.delete("output");
  saveLayout();
  const tab = tabs.find(item => item.id === id)!;
  selectTab(tab);
  tab.focus();
  byId("output").scrollIntoView({ block: "nearest" });
}
const netlist = { label: "View netlist", run: () => showOutput("netlist") };
byId("show-netlist").onclick = netlist.run;

const help: Record<string, Command> = {};
for (const [id, label] of Object.entries({
  guide: "Workspace guide", shortcuts: "Keyboard shortcuts", about: "About PieSPICE 3D",
})) {
  help[id] = {
    label,
    run() {
      byId("heading").textContent = label;
      for (const section of dialog.querySelectorAll("div")) section.hidden = section.id !== id;
      dialog.showModal();
    },
  };
}
help.shortcuts.key = "?";
for (const button of document.querySelectorAll<HTMLElement>("[data-guide]")) {
  button.onclick = help[button.dataset.guide!].run;
}

function revealExplorer() {
  if (byId("explorer").hidden) panelCommands.find(command => command.label === "Explorer")!.run();
}

const stack = new LayerStack();
const grid = installGrid(stack);
const trace = {
  label: "Trace net",
  disabled: grid.objects.nets.disabled,
  run() {
    if (trace.disabled()) return;
    if (byId("inspector").hidden) panelCommands.find(command => command.label === "Inspector")!.run();
    grid.objects.nets.open();
  },
};
const library = installLibrary(revealExplorer, grid.objects.placeComponent);
const edits = grid.objects.history;
const layers = installLayerPanel(stack, edits, grid.layersChanged, grid.objects.contents, revealExplorer);
let noticeTimer: number;
function notify(message: string) {
  byId("notice").textContent = message;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(refresh, 3500);
}
const projects = installProjects(stack, grid, layers.render, notify);
function historyCommand(id: "undo" | "redo", label: string, key: string) {
  const button = byId(id) as HTMLButtonElement;
  const next = () => id === "undo" ? edits.undoLabel : edits.redoLabel;
  function refreshButton() {
    const action = next();
    button.disabled = !action;
    button.title = (action ? label + " " + action : "Nothing to " + id) + " (" + key + ")";
  }
  function run() {
    const visible = stack.visible;
    const action = edits[id]();
    if (!action) return;
    const updated = stack.visible;
    layers.render();
    grid.layersChanged(visible.length !== updated.length || visible.some((layer, i) => layer !== updated[i]), true);
    byId("grid").focus({ preventScroll: true });
    notify((id === "undo" ? "Undone · " : "Redone · ") + action[0].toUpperCase() + action.slice(1));
  }
  button.onclick = run;
  return { label, key, run, disabled: () => !next(), refreshButton };
}
const undo = historyCommand("undo", "Undo", "Ctrl+Z");
const redo = historyCommand("redo", "Redo", "Ctrl+Y");
const solver = installSolver(showOutput, grid.objects.items, frame => {
  grid.objects.heatmap.update(frame);
  grid.objects.probes.update(frame?.point);
}, locate);
edits.onChange = () => {
  undo.refreshButton();
  redo.refreshButton();
  projects.update();
  solver.changed();
};
edits.onChange();
const check = { label: "Check connections", run: () => showOutput("checks") };
byId("check").onclick = check.run;
const closeMenu = installMenus({
  File: [...projects.commands, ...grid.objects.models.commands(notify), grid.objects.netlist.actions(showOutput, notify)],
  Edit: [undo, redo, ...grid.objects.edit, "Select all"],
  View: [...grid.modes, ...panelCommands, focusMode, grid.lines, grid.origin, {
    label: "Reset layout",
    run() {
      hidden.clear();
      grid.reset();
      saveLayout();
      selectTab(tabs[0]);
    },
  }, ...grid.camera, layers.isolate, layers.showAll],
  Place: [library.browse, grid.objects.place, ...library.commands, grid.objects.wire, grid.objects.junction, grid.objects.via],
  Circuit: [layers.add, layers.manage, check, trace, netlist],
  Simulate: [solver.check, solver.settings, solver.sweep, solver.transient, solver.ac, solver.steps, solver.op, "Stop", grid.objects.probes.command, grid.objects.heatmap.command,
    { label: "View results", run: () => showOutput("results") },
    { label: "View log", run: () => showOutput("log") }],
  Help: Object.values(help),
});

const shortcuts = [
  projects.open, projects.save, projects.copy, undo, redo, focusMode, help.shortcuts, { label: "Exit focus mode", key: "Esc" },
];
for (const command of shortcuts) {
  const term = document.createElement("dt");
  const key = document.createElement("dd");
  term.textContent = command.label;
  key.textContent = command.key!;
  dialog.querySelector("dl")!.append(term, key);
}
document.addEventListener("keydown", event => {
  const target = event.target as HTMLElement;
  if (document.querySelector("dialog[open]") || event.isComposing || event.altKey ||
      target.isContentEditable || target.matches("input, textarea")) return;
  if (event.ctrlKey || event.metaKey) {
    const key = event.key.toLowerCase();
    const command = key === "s" ? (event.shiftKey ? projects.copy : projects.save) :
      key === "o" && !event.shiftKey ? projects.open : key === "z" ? (event.shiftKey ? redo : undo) :
      key === "y" && !event.shiftKey ? redo : undefined;
    if (!command) return;
    event.preventDefault();
    if (event.repeat) return;
    closeMenu(true);
    command.run();
    return;
  }
  if (event.repeat || target.matches("select")) return;
  if (target.id === "grid" && event.key.toLowerCase() === "t") {
    trace.run();
  } else if (event.key === "?") {
    closeMenu(true);
    help.shortcuts.run();
  } else if ((event.shiftKey && event.key.toLowerCase() === "f") ||
             (event.key === "Escape" && focusing)) {
    closeMenu(true);
    if (target.closest("aside, #output")) byId("focus").focus();
    focusMode.run();
  }
});
for (const button of document.querySelectorAll<HTMLButtonElement>("button:disabled:not(#layers *, .tools [id], #explorer-wire, #explorer-via)")) {
  button.title = (button.getAttribute("aria-label") || button.textContent) + " · Unavailable in this build";
}
renderIcons();
selectTab(tabs[0]);
refresh();
