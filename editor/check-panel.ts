import { checkCircuit, type Diagnostic } from "./diagnostics";
import type { ConnectionContext } from "./connectivity";

type Locate = (layer: number, endpoint: string) => void;

const advice: Record<Diagnostic["code"], string> = {
  bypassed_diode: "Bypassed diode. Anode and cathode share a net.",
  missing_control: "Missing control. Edit the source and select an independent voltage source to sense current.",
  bypassed_current: "Bypassed current source. Both output pins share one net.",
  shorted_controlled_voltage: "Shorted controlled voltage source. Separate the two output pins.",
  no_devices: "No devices. Place a resistor or voltage source to begin.",
  missing_ground: "Missing ground. Place Ground and wire it to the reference net.",
  floating_island: "Floating circuit. Connect this group to a DC reference path. Check capacitor plates, current outputs, MOS gates and sensing pins.",
  shorted_source: "Shorted voltage source. Separate its + and − nets or remove the bypass.",
  redundant_source: "Both ends of a 0 V source share a net. Remove the bypass to define its current.",
  shorted_inductor: "Shorted inductor. Remove the bypass to define its DC current.",
  bypassed_capacitor: "Bypassed capacitor. Both plates share a net. Check the parallel wiring.",
  source_loop: "Ideal voltage source or inductor loop. Break the loop to avoid conflicting voltages or undefined currents.",
  bypassed_resistor: "Bypassed resistor. Both pins share a net. Check the parallel wiring.",
  open_pin: "Open pin. Connect another device or ground unless this end is intentionally open.",
  unused_net: "Unused conductor. Wire it to a device or remove it.",
  unused_contact: "Unused via contact. Wire it on this layer or review the via layers.",
  dangling_junction: "Wire ends at a junction. Continue the connection if needed.",
};

export function installChecks() {
  const panel = document.querySelector<HTMLElement>('[aria-labelledby="checks"]')!;
  const summary = document.getElementById("check-summary")!;
  const list = document.getElementById("check-list")!;
  let latest: ConnectionContext;
  let locate: Locate;
  let previous = "";

  function render() {
    const { snapshot, labels, nodes } = latest;
    const issues = checkCircuit(snapshot, nodes);
    // Prefer the first placed pin for navigation, independent of the UUID order.
    const order = new Map([...labels.keys()].map((id, i) => [id, i]));
    const rows = issues.map(issue => {
      const id = issue.endpoint_ids.reduce((first, next) =>
        !first || order.get(next)! < order.get(first)! ? next : first, "");
      return { issue, id, label: labels.get(id) };
    });
    rows.sort((a, b) => a.issue.severity.localeCompare(b.issue.severity) ||
      (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1));
    const key = JSON.stringify(rows);
    if (previous === key) return;
    previous = key;
    const errors = issues.filter(i => i.severity === "error").length;
    const warnings = issues.length - errors;
    summary.textContent = issues.length ?
      errors + (errors === 1 ? " error" : " errors") + " · " +
      warnings + (warnings === 1 ? " warning" : " warnings") : "No wiring issues found";
    summary.dataset.state = errors ? "error" : warnings ? "warning" : "clear";
    list.replaceChildren();
    for (const { issue, id, label } of rows) {
      const row = document.createElement("li");
      row.dataset.code = issue.code;
      const badge = document.createElement("strong");
      badge.dataset.state = issue.severity;
      badge.textContent = issue.severity === "error" ? "Error" : "Warning";
      const description = document.createElement("span");
      description.textContent = advice[issue.code];
      row.append(badge, description);
      if (label) {
        const link = document.createElement("button");
        link.textContent = "L" + label.layer + " · " + label.pin;
        link.title = "Select and trace " + label.pin + " on layer " + label.layer;
        link.onclick = () => locate(label.layer, id);
        row.append(link);
      }
      list.append(row);
    }
    list.scrollTop = 0;
  }

  return {
    refresh(context: ConnectionContext) {
      latest = context;
      if (!panel.hidden) render();
    },
    open(callback: Locate) {
      locate = callback;
      render();
    },
  };
}
