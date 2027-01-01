import type { ConnectionContext, ElectricalNode } from "./connectivity";
import type { WorkspaceObjects } from "./objects";
import { terminal, type Wire } from "./wires";

export function installNetPanel(items: WorkspaceObjects, redraw: () => void) {
  const panel = document.getElementById("connectivity")!;
  const picker = document.querySelector<HTMLSelectElement>("#net-picker")!;
  const buttons = document.getElementById("net-pins")!;
  const summary = document.getElementById("net-summary")!;
  const members = document.getElementById("net-members")!;
  const clear = document.querySelector<HTMLButtonElement>("#clear-net")!;
  let traceEndpoint: (id: string) => void;
  let anchor = "";
  let branches = new Set<string>();
  let highlighted = new Set<string>();
  let selected: string[] = [];
  const caption = ({ layer, pin }: { layer: number; pin: string }) => "L" + layer + " · " + pin;

  function refresh({ nodes, labels }: ConnectionContext, wire?: Wire) {
    const byPin = new Map<string, ElectricalNode>();
    branches = new Set(nodes.flatMap(n => n.branch_ids));
    for (const node of nodes) {
      for (const id of node.endpoint_ids) byPin.set(id, node);
    }
    // Number nets in object order for display only. Retain a trace by its endpoint
    // UUID, so renames and unrelated merges cannot redirect it to another net.
    const names = new Map<ElectricalNode, string>();
    let number = 1;
    picker.replaceChildren(new Option("Trace a net…", ""));
    for (const [id, label] of labels) {
      const node = byPin.get(id)!;
      if (names.has(node)) continue;
      const name = node.is_ground ? "0 · Ground" : "N" + number++;
      names.set(node, name);
      picker.add(new Option(name + " · " + caption(label), id));
    }
    panel.hidden = !nodes.length;
    summary.textContent = nodes.length + (nodes.length === 1 ? " net" : " nets") +
      " · " + branches.size + (branches.size === 1 ? " branch point" : " branch points");
    const item = items.selected;
    selected = wire ? [terminal(wire.start).id] : item && item.type !== "marker" ?
      item.terminals.map(p => p.id) : [];
    buttons.replaceChildren();
    for (const id of selected) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.pin = id;
      const pin = wire?.name ?? labels.get(id)!.pin;
      button.textContent = pin + " · " + names.get(byPin.get(id)!);
      button.title = "Trace " + pin;
      button.onclick = () => change(highlighted.has(id) ? "" : id);
      buttons.append(button);
    }

    function trace(id: string) {
      const node = byPin.get(id);
      anchor = node ? id : "";
      highlighted = new Set(node ? [...node.endpoint_ids, ...node.wire_ids, ...node.via_ids] : []);
      picker.value = node ? [...picker.options].find(option => highlighted.has(option.value))!.value : "";
      for (const b of buttons.querySelectorAll("button")) {
        b.setAttribute("aria-pressed", String(highlighted.has(b.dataset.pin!)));
      }
      clear.hidden = !node;
      members.hidden = !node;
      members.replaceChildren();
      if (!node) return;
      const heading = document.createElement("strong");
      heading.textContent = names.get(node) + " · " + node.wire_ids.length + (node.wire_ids.length === 1 ? " wire" : " wires");
      members.append(heading);
      for (const [key, label] of labels) {
        if (!highlighted.has(key)) continue;
        const row = document.createElement("div");
        row.textContent = caption(label) + (branches.has(key) ? " · Branch" : "");
        members.append(row);
      }
    }
    function change(id: string) {
      trace(id);
      redraw();
    }
    picker.onchange = () => change(picker.value);
    clear.onclick = () => change("");
    traceEndpoint = change;
    trace(anchor);
  }

  return {
    refresh,
    trace: (id: string) => traceEndpoint(id),
    disabled: () => panel.hidden,
    open() {
      if (panel.hidden) return;
      if (selected.length === 1 && !highlighted.has(selected[0])) buttons.querySelector("button")!.click();
      (buttons.querySelector("button") ?? picker).focus();
      panel.scrollIntoView({ block: "nearest" });
    },
    paint(svg: SVGSVGElement) {
      for (const element of svg.querySelectorAll<SVGElement>(".wire, .via, circle[data-id]")) {
        const id = element.dataset.id!;
        if (branches.has(id)) element.classList.add("branch");
        if (highlighted.has(id)) element.classList.add("traced");
      }
    },
  };
}
