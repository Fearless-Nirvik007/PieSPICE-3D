import { checkCircuit } from "./diagnostics";
import type { WorkspaceObjects } from "./objects";

type Report = {
  job: string;
  version: string | null;
  revision: string;
  warnings: string[];
} & ({ passed: true; readings: Record<string, number> } | { passed: false; message: string });

function measurement(value: number, unit: string) {
  const magnitude = Math.abs(value);
  for (const [scale, prefix] of [[1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]] as const) {
    if (magnitude >= scale) return Number((value / scale).toPrecision(9)) + " " + prefix + unit;
  }
  return Number(value.toPrecision(9)) + " " + unit;
}

function readingsTable(readings: Record<string, number>) {
  const table = document.createElement("table");
  table.setAttribute("aria-label", "DC operating point");
  const head = table.createTHead().insertRow();
  for (const title of ["SPICE vector", "Value", "Reference"]) {
    const column = document.createElement("th");
    column.scope = "col";
    column.textContent = title;
    head.append(column);
  }
  const body = table.createTBody();
  for (const [name, value] of Object.entries(readings)) {
    const voltage = name.startsWith("v(");
    const unit = voltage ? "V" : "A";
    const row = body.insertRow();
    row.insertCell().textContent = name.toUpperCase();
    const cell = row.insertCell();
    cell.textContent = measurement(value, unit);
    cell.title = value + " " + unit;
    row.insertCell().textContent = voltage ? "Ground (0)" : "Into source (+)";
  }
  return table;
}

export function installOperatingPoint(
  items: WorkspaceObjects, session: string | undefined, play: HTMLButtonElement,
  busy: (value: boolean) => void, show: (tab: string) => void,
  log: (state: "ready" | "busy" | "error" | "info", title: string, detail: string) => void,
) {
  const results = document.getElementById("results-view")!;
  let submitted: string | undefined;
  if (session) document.getElementById("analysis-mode")!.textContent = "DC operating point · .op";
  play.title = session ? "Run DC operating point (.op) on all layers" : "Open Start-PieSPICE.cmd to run DC";

  function message(state: string, title: string, detail: string) {
    results.dataset.state = state;
    const heading = document.createElement("strong");
    heading.textContent = title;
    const note = document.createElement("p");
    note.textContent = detail;
    results.replaceChildren(heading, note);
  }

  function changed() {
    if (submitted !== undefined && submitted !== JSON.stringify(items.snapshot())) {
      submitted = undefined;
      message("stale", "Circuit changed", "Run again to calculate the current DC operating point.");
    }
  }

  function fail(detail: string) {
    submitted = undefined;
    message("error", "DC operating point unavailable", detail);
    log("error", "DC operating point unavailable", detail);
  }

  async function run() {
    if (!session || play.disabled) return;
    const snapshot = items.snapshot();
    const issues = checkCircuit(snapshot);
    if (issues.some(issue => issue.severity === "error")) {
      show("checks");
      return;
    }

    submitted = JSON.stringify(snapshot);
    busy(true);
    show("results");
    message("busy", "Running DC operating point…", "All layers · Local ngspice");
    log("busy", "DC operating point · .op", "Checking the circuit and running ngspice locally.");
    try {
      const response = await fetch("/ngspice/op", {
        method: "POST", headers: { "Content-Type": "application/json", "X-PieSPICE-Session": session },
        body: submitted, redirect: "error", mode: "same-origin", signal: AbortSignal.timeout(35000),
      });
      if (!response.ok) {
        if (!submitted) {
          log("info", "Circuit changed during the run", "Run again with the current drawing.");
          return;
        }
        fail(response.status === 409 ? "Another solver job is running. Try again shortly." :
          response.status === 413 ? "The circuit exceeds the 10 MiB solver limit." :
          response.status === 422 ? "Check the wiring and ensure at least one device node is outside ground." :
          response.status === 500 ? "Check write access and free space in the runs folder." :
          "Save your project and restart the local workspace.");
        return;
      }
      const data: Report = await response.json();
      const path = "Local records · runs/" + data.job + "/";
      changed();
      if (!submitted) {
        log("info", "Circuit changed during the run", "Discarded the earlier result. " + path);
        return;
      }
      if (!data.passed) {
        fail(data.message + " " + path);
        return;
      }
      const count = data.warnings.length;
      const note = count ? count + (count === 1 ? " wiring warning" : " wiring warnings") + " · Review Checks" :
        "All layers · ngspice " + data.version;
      message(count ? "warning" : "ready", "DC operating point", note);
      results.append(readingsTable(data.readings));
      log("ready", "DC operating point complete · ngspice " + data.version,
        path + " · Circuit revision " + data.revision);
    } catch {
      if (submitted) fail("Save your project, restart the local workspace and retry in its new tab.");
      else log("info", "Circuit changed during the run", "Run again with the current drawing.");
    } finally {
      busy(false);
    }
  }
  play.onclick = run;
  return { op: { label: "Run", run, disabled: () => play.disabled }, changed };
}
