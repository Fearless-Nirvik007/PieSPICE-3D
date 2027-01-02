import { definitions } from "./components";
import { extractNodes } from "./connectivity";
import { numberNodes } from "./netlist";
import type { WorkspaceObjects } from "./objects";

export type SolverFailure = {
  stage: string;
  code: string;
  exit_code: number | null;
  target: string | null;
};

export type Locate = (layer: number, endpoint: string) => void;

const headings = new Map([
  ["singular_matrix", "Singular matrix"],
  ["convergence", "DC convergence problem"],
  ["solver_warning", "Solver warning"],
  ["solver_error", "Solver error"],
  ["aborted", "Simulation interrupted"],
  ["nonzero_exit", "Unexpected solver exit"],
  ["timeout", "Solver time limit reached"],
  ["missing_solver", "ngspice unavailable"],
  ["launch_failed", "Solver could not start"],
  ["invalid_version", "Unrecognized solver"],
  ["invalid_output", "DC output rejected"],
]);

export function validFailure(failure: SolverFailure) {
  return failure && ["discovery", "version", "dc", "tran", "ac", "results"].includes(failure.stage) &&
    headings.has(failure.code) && (failure.exit_code === null || Number.isInteger(failure.exit_code)) &&
    (failure.target === null || (typeof failure.target === "string" &&
      /^(N[1-9][0-9]{0,8}|[VLEH][A-Z0-9_]{1,23}#BRANCH)$/.test(failure.target)));
}

export function failureTitle(failure: SolverFailure, transient = false, ac = false) {
  const title = headings.get(failure.code)!;
  return (ac ? title.replace(/^DC /, "AC ") : transient ? title.replace(/^DC /, "Transient ") : title) + " · Readings withheld";
}

export function failureRecord(failure: SolverFailure) {
  const exit = failure.exit_code === null ? "" : " · Process exit " + failure.exit_code;
  return "Stage " + failure.stage + " · " + failure.code + exit;
}

// Resolve only a device pin in this submitted drawing. A solver hint is a starting
// point for inspection and does not establish which part caused the failure.
function findPin(items: WorkspaceObjects, target: string) {
  const snapshot = items.snapshot();
  const { parts, names, byPin } = numberNodes(snapshot, extractNodes(snapshot));
  for (const part of parts) {
    if ([definitions.source, definitions.inductor, definitions.vcvs, definitions.ccvs].some(d => d.kind === part.kind) &&
        part.reference.toUpperCase() + "#BRANCH" === target) {
      return part.terminals[0].id;
    }
    for (const pin of part.terminals) {
      if (names.get(byPin.get(pin.id)!) === target) return pin.id;
    }
  }
}

export function failureActions(items: WorkspaceObjects, failure: SolverFailure,
  locate: Locate, show: (tab: string) => void, run: () => void) {
  const actions = document.createElement("div");
  actions.className = "dc-actions";
  function action(label: string, launch: () => void) {
    const button = document.createElement("button");
    button.textContent = label;
    button.onclick = launch;
    actions.append(button);
  }
  if ((failure.stage === "dc" || failure.stage === "tran" || failure.stage === "ac") && failure.code === "singular_matrix" && failure.target) {
    const id = findPin(items, failure.target);
    const label = id && items.endpointLabels().get(id);
    if (id && label) {
      action("Locate L" + label.layer + " · " + label.pin, () => locate(label.layer, id));
    }
  }
  if (failure.stage === "dc" || failure.stage === "tran" || failure.stage === "ac" || failure.stage === "results") {
    action("Review checks", () => show("checks"));
    action("Inspect netlist", () => show("netlist"));
  }
  action("Run again", run);
  return actions;
}
