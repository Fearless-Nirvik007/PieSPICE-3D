import { installOperatingPoint, type CheckedDC } from "./operating-point";
import { failureRecord, type Locate, type SolverFailure } from "./solver-failure";
import type { WorkspaceObjects } from "./objects";

type CheckReport = {
  passed: boolean;
  failure?: SolverFailure;
  version: string | null;
  job: string;
  message: string;
  cases: { lower_ohm: number; midpoint_v: number; source_a: number }[];
};

export function installSolver(show: (tab: string) => void, items: WorkspaceObjects,
  updateProbes: (result?: CheckedDC) => void, locate: Locate) {
  const session = document.querySelector<HTMLMetaElement>('meta[name="piespice-session"]')?.content;
  const button = document.querySelector<HTMLButtonElement>("#check-ngspice")!;
  const status = document.getElementById("solver-status")!;
  const log = document.getElementById("log-view")!;
  const play = document.querySelector<HTMLButtonElement>("#run-op")!;
  const settings = document.querySelector<HTMLButtonElement>("#analysis-settings")!;
  let running = false;
  function busy(value: boolean) {
    running = button.disabled = value;
    settings.disabled = play.disabled = !session || value;
  }
  busy(false);

  status.textContent = session ? "Reference check · Not run" : "Standalone editor";
  button.title = session ? "Test ngspice with two built-in circuits" : "How to start the local solver";

  function display(state: "ready" | "busy" | "error" | "info", title: string, detail: string) {
    log.dataset.state = state;
    const heading = document.createElement("strong");
    heading.textContent = title;
    const message = document.createElement("p");
    message.textContent = detail;
    log.replaceChildren(heading, message);
    log.scrollTop = 0;
  }

  function report(data: CheckReport) {
    const version = data.version ? "ngspice " + data.version : "ngspice";
    if (data.passed && data.cases.length === 2) {
      status.textContent = version + " · Check passed";
      display("ready", version + " · 2 of 2 reference checks passed",
        "Installation test only. Each reference uses a 0.2 V supply and a 10 kΩ upper resistor.");
      const table = document.createElement("table");
      table.setAttribute("aria-label", "Fixed ngspice reference readings");
      const header = table.createTHead().insertRow();
      for (const label of ["Lower resistor", "Midpoint", "Current into V1 (+)"]) {
        const th = document.createElement("th");
        th.scope = "col";
        th.textContent = label;
        header.append(th);
      }
      const body = table.createTBody();
      for (const c of data.cases) {
        const row = body.insertRow();
        row.insertCell().textContent = c.lower_ohm / 1000 + " kΩ";
        row.insertCell().textContent = c.midpoint_v + " V";
        row.insertCell().textContent = Number((c.source_a * 1e6).toPrecision(8)) + " µA";
      }
      log.append(table);
    } else {
      status.textContent = "ngspice · Check failed";
      display("error", version + " · Installation check failed",
        data.message + (data.failure ? " " + failureRecord(data.failure) : ""));
    }
    const path = document.createElement("p");
    path.textContent = "Local records · runs/" + data.job + "/";
    log.append(path);
  }

  async function run() {
    if (running) return;
    show("log");
    if (!session) {
      display("info", "Start the local workspace",
        "Save any edits first. On Windows, open Start-PieSPICE.cmd in the project folder. " +
        "Or run python -m core.workspace from that folder. In the new tab, choose Simulate → Check ngspice.");
      return;
    }
    busy(true);
    status.textContent = "Checking ngspice…";
    display("busy", "Checking the local ngspice installation…", "Testing two fixed reference circuits.");
    try {
      const response = await fetch("/ngspice/check", {
        method: "POST", headers: { "X-PieSPICE-Session": session },
        redirect: "error", mode: "same-origin", signal: AbortSignal.timeout(55000),
      });
      if (!response.ok) {
        status.textContent = "ngspice · Check unavailable";
        display("error", "Could not run the installation check",
          response.status === 409 ? "Another solver job is running. Try again shortly." :
          response.status === 500 ? "Check write access and free space in the project's runs folder." :
          "Save your drawing and reopen the local workspace.");
        return;
      }
      report(await response.json());
    } catch {
      status.textContent = "ngspice · Connection lost";
      display("error", "Local workspace unavailable",
        "Save any edits, restart the local workspace and retry the check in its new tab.");
    } finally {
      busy(false);
    }
  }
  button.onclick = run;
  const check = { label: "Check ngspice", run, disabled: () => running };
  const analysis = installOperatingPoint(items, session, play, updateProbes, busy, show, display, locate);
  return { check, ...analysis };
}
