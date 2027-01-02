import type { Spectrum } from "./ac";
import type { Timeline } from "./transient";
import { installAnalysis, type Grid } from "./dc-sweep";
import { definitions } from "./components";
import { checkedResults, requestDigest, type DCReport } from "./dc-results";
import { failureActions, failureRecord, failureTitle, validFailure, type Locate } from "./solver-failure";
import { checkCircuit } from "./diagnostics";
import type { WorkspaceObjects } from "./objects";
import { measurement, voltageGain } from "./readings";
import { waveforms } from "./waveforms";

export { measurement };

export type CheckedDC = ReturnType<typeof checkedResults>[number];

export function phaseLabel(phase: number | null) {
  return phase === null ? "∠ —" : "∠ " + Number(phase.toFixed(5)) + "°";
}

export function currentDirection(kind: string, transient = false, ac = false) {
  if (ac && kind === definitions.current.kind) return "+ → − · AC sensor";
  if (ac && kind === definitions.capacitor.kind) return "1 → 2 · AC sensor";
  if (transient && kind === definitions.current.kind) return "+ → − · ngspice";
  if (transient && kind === definitions.capacitor.kind) return "1 → 2 · ngspice";
  if (kind === definitions.diode.kind) return "VAK · into A";
  if (kind === definitions.npn.kind || kind === definitions.pnp.kind) return "VCE · into C";
  if (kind === definitions.nmos.kind || kind === definitions.pmos.kind) return "VDS · into D";
  if (kind === definitions.current.kind) return "+ → − · DC setting";
  if (kind === definitions.vccs.kind) return "+ → − · gm × Vctrl";
  if (kind === definitions.cccs.kind) return "+ → − · gain × Ictrl";
  if (kind === definitions.source.kind || kind === definitions.vcvs.kind || kind === definitions.ccvs.kind) return "+ → − · ngspice";
  if (kind === definitions.inductor.kind) return "1 → 2 · ngspice";
  if (kind === definitions.capacitor.kind) return "1 → 2 · DC open";
  return "1 → 2 · Ohm’s law";
}

function readingsTable(points: CheckedDC[], updateProbes: (result: CheckedDC) => void, grid?: Grid | Timeline | Spectrum) {
  const ac = grid?.kind === "ac";
  const gain = ac && grid.reference[0].toUpperCase() === "V";
  const timed = grid?.kind === "tran";
  let data = points[0];
  const tools = document.createElement("div");
  tools.className = "sweep-tools";
  const picker = document.createElement("select");
  picker.setAttribute("aria-label", ac ? "Frequency sample" : timed ? "Time sample" : "Sweep point");
  const device = document.createElement("select");
  device.setAttribute("aria-label", ac ? "AC device" : timed ? "Transient device" : "Sweep device");
  let view = grid ? 2 : 0;
  function select(index: number) {
    picker.selectedIndex = index;
    data = points[index];
    updateProbes(data);
    if (view === 3) return plot!.move(index);
    if (view !== 2) return render(view);
    table.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    table.tBodies[0].rows[index].querySelector("button")!.setAttribute("aria-pressed", "true");
  }
  if (grid) {
    tools.append(ac ? "Frequency" : timed ? "Sample" : "Point", picker, device);
    for (const [index, p] of points.entries()) {
      picker.add(new Option((index + 1) + " · " + (timed || ac ? "" : grid.reference + " = ") + measurement(p.bias!, grid.unit)));
    }
    for (const part of data.devices) device.add(new Option(part.reference + " · " + currentDirection(part.kind, timed, ac), part.id));
    if (!timed && !ac) device.value = grid.spec.source_id;
    else {
      const storage = data.devices.find(p => p.kind === definitions.capacitor.kind || p.kind === definitions.inductor.kind);
      device.value = storage?.id ?? (ac ? grid.spec.source_id : grid.spec.pulse?.source_id) ?? data.devices[0].id;
    }
    picker.onchange = () => {
      select(picker.selectedIndex);
      if (view === 2) table.tBodies[0].rows[picker.selectedIndex].scrollIntoView({ block: "nearest" });
    };
    device.onchange = () => {
      changedDevice = true;
      render(2);
    };
  }
  const table = document.createElement("table");
  let changedDevice = false;
  const plot = grid ? waveforms(points, grid, tools, device, select) : undefined;
  const output = document.createElement("div");
  if (timed || ac) output.className = "time-data";
  output.append(table);
  const controls = document.createElement("div");
  controls.className = "dc-views";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", ac ? "AC result view" : timed ? "Transient result view" : "DC result view");
  const buttons = (grid ? ["SPICE", "Devices", ac ? "Frequency" : timed ? "Time" : "Sweep", "Waveforms"] : ["SPICE", "Devices"]).map((title, index) => {
    const button = document.createElement("button");
    button.textContent = title;
    button.onclick = () => render(index);
    controls.append(button);
    return button;
  });
  function reading(row: HTMLTableRowElement, value: number, unit: string, phase?: number | null) {
    const cell = row.insertCell();
    cell.textContent = measurement(value, unit);
    cell.title = value + " " + unit;
    if (phase !== undefined) {
      cell.className = "ac-value";
      const label = document.createElement("span");
      label.className = "ac-angle";
      label.textContent = " " + phaseLabel(phase);
      cell.append(label);
      cell.title += phase === null ? " · Phase undefined at zero" : " · " + phase + "°";
    }
  }
  function render(index: number) {
    view = index;
    const devices = view === 1;
    const sweep = view === 2;
    device.hidden = !sweep;
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === view)));
    output.hidden = view === 3;
    if (view === 3) {
      plot!.show(picker.selectedIndex, changedDevice);
      changedDevice = false;
      return;
    }
    const fromWaveform = plot && !plot.host.hidden;
    if (fromWaveform) {
      plot.hide();
      output.before(tools);
    }
    output.scrollTop = 0;
    table.replaceChildren();
    table.classList.toggle("sweep-table", sweep);
    table.classList.toggle("devices", devices);
    table.setAttribute("aria-label", ac ? (sweep ? "AC response" : devices ? "AC devices" : "AC vectors") : timed ? (sweep ? "Transient readings" : devices ? "Transient devices" : "Transient vectors") : sweep ? "DC sweep readings" : devices ? "DC device readings" : "DC operating point");
    const head = table.createTHead().insertRow();
    const ref = data.devices[device.selectedIndex]?.reference;
    const titles = sweep ? ["Point", ac ? "Frequency" : timed ? "Time" : grid!.reference + " bias", ref + " voltage", ref + " current"] : devices ? ["Device", "Voltage", "Current", "Direction · Method"] :
      ["SPICE vector", "Value", "Reference", "Device pins"];
    if (sweep && gain) titles.push("Gain (dB)");
    for (const title of titles) {
      const column = document.createElement("th");
      column.scope = "col";
      column.textContent = title;
      head.append(column);
    }
    const body = table.createTBody();
    if (sweep) {
      for (const [i, point] of points.entries()) {
        const row = body.insertRow();
        const part = point.devices[device.selectedIndex];
        const pick = document.createElement("button");
        pick.textContent = String(i + 1);
        pick.setAttribute("aria-label", "Inspect point " + (i + 1));
        pick.setAttribute("aria-pressed", String(point === data));
        pick.onclick = () => select(i);
        row.insertCell().append(pick);
        reading(row, point.bias!, grid!.unit);
        const angles = point.phases?.devices[part.id];
        reading(row, part.voltage_v, "V", angles?.v);
        reading(row, part.current_a, "A", angles?.i);
        if (gain) {
          const db = voltageGain(part.voltage_v, grid.spec.magnitude);
          const cell = row.insertCell();
          cell.textContent = Number.isFinite(db) ? String(Number(db.toFixed(6))) : "−∞";
          cell.title = "Voltage magnitude across " + part.reference + " relative to " + grid.reference;
        }
      }
      if (fromWaveform) body.rows[picker.selectedIndex].scrollIntoView({ block: "nearest" });
    } else if (devices) {
      for (const part of data.devices) {
        const row = body.insertRow();
        row.dataset.componentId = part.id;
        const label = row.insertCell();
        label.textContent = part.reference;
        label.title = "Component ID · " + part.id;
        const angles = data.phases?.devices[part.id];
        reading(row, part.voltage_v, "V", angles?.v);
        reading(row, part.current_a, "A", angles?.i);
        row.insertCell().textContent = currentDirection(part.kind, timed, ac);
      }
    } else {
      for (const { name, value, pins, type } of data.rows) {
        const row = body.insertRow();
        const voltage = name.startsWith("v(");
        row.insertCell().textContent = name.toUpperCase();
        reading(row, value, voltage ? "V" : "A", data.phases?.vectors[name]);
        row.insertCell().textContent = voltage ? "Ground (0)" : ac && name.startsWith("i(v.") ? "Into " + pins[0] : type === "pmos" ? "PMOS · −ID" :
          type ? "Into " + pins[0].split(".")[1] : name.startsWith("i(l") || name.startsWith("i(@c") ? "Into pin 1" : "Into source (+)";
        row.insertCell().textContent = pins.join(" · ");
      }
    }
  }
  render(view);
  const content = plot ? [tools, output, plot.host] : [table];
  return { controls, content, dispose: plot?.hide };
}

export function installOperatingPoint(
  items: WorkspaceObjects, session: string | undefined, play: HTMLButtonElement,
  updateProbes: (result?: CheckedDC) => void, busy: (value: boolean) => void, show: (tab: string) => void,
  log: (state: "ready" | "busy" | "error" | "info", title: string, detail: string) => void,
  locate: Locate,
) {
  const results = document.getElementById("results-view")!;
  let submitted: string | undefined;
  let disposePlot: (() => void) | undefined;
  const analysis = installAnalysis(items, play, run);
  play.title = session ? "Run DC operating point (.op) on all layers" : "Open Start-PieSPICE.cmd to simulate";

  function message(state: string, title: string, detail: string) {
    disposePlot?.();
    disposePlot = undefined;
    results.dataset.state = state;
    const heading = document.createElement("strong");
    heading.textContent = title;
    const note = document.createElement("p");
    note.textContent = detail;
    results.replaceChildren(heading, note);
    results.scrollTop = 0;
  }

  function changed() {
    if (session) analysis.refresh();
    if (submitted !== undefined && submitted !== JSON.stringify(items.snapshot())) {
      submitted = undefined;
      updateProbes();
      message("stale", "Circuit changed", "Run again with the current drawing.");
    }
  }

  function fail(detail: string, title = analysis.grid()?.kind === "ac" ? "AC analysis unavailable" : analysis.grid()?.kind === "tran" ? "Transient unavailable" : analysis.grid() ? "DC sweep unavailable" : "DC operating point unavailable", record = "") {
    // Keep the submitted snapshot so edits invalidate any diagnostic navigation.
    updateProbes();
    message("error", title, detail);
    log("error", title, detail + record);
  }

  async function run() {
    if (!session || play.disabled) return;
    const snapshot = items.snapshot();
    const issues = checkCircuit(snapshot);
    if (issues.some(issue => issue.severity === "error")) {
      show("checks");
      return;
    }

    const grid = analysis.grid();
    const timed = grid?.kind === "tran";
    const ac = grid?.kind === "ac";
    const operation = grid?.kind ?? "op";
    const name = ac ? "AC analysis" : timed ? "Transient analysis" : grid ? "DC sweep" : "DC operating point";
    const circuit = JSON.stringify(snapshot);
    const body = grid ? JSON.stringify({ circuit: snapshot, [ac ? "ac" : timed ? "transient" : "sweep"]: grid.spec }) : circuit;
    updateProbes();
    submitted = circuit;
    busy(true);
    show("results");
    message("busy", "Running " + name + "…", "All layers · Local ngspice");
    log("busy", name + " · " + (grid?.command ?? ".op"), "Checking the circuit and running ngspice locally.");
    try {
      const response = await fetch("/ngspice/" + operation, {
        method: "POST", headers: { "Content-Type": "application/json", "X-PieSPICE-Session": session },
        body, redirect: "error", mode: "same-origin", signal: AbortSignal.timeout(35000),
      });
      if (!response.ok) {
        if (!submitted) {
          log("info", "Circuit changed during the run", "Run again with the current drawing.");
          return;
        }
        fail(response.status === 409 ? "Another solver job is running. Try again shortly." :
          response.status === 413 ? "The circuit exceeds the 10 MiB solver limit." :
          response.status === 415 ? "The workspace rejected the request format. Rebuild and reopen the local workspace." :
          response.status === 422 ? "Check the wiring and ensure at least one device node is outside ground." :
          response.status === 500 ? "Check write access and free space in the runs folder." :
          "Save your project and restart the local workspace.");
        return;
      }
      const data: DCReport | null = await response.json().catch(error => {
        if (error instanceof SyntaxError) return null;
        throw error;
      });
      const digest = await requestDigest(body);
      changed();
      if (!submitted) {
        log("info", "Circuit changed during the run", "Discarded the earlier result. Run the current drawing again.");
        return;
      }
      if (!data || typeof data.passed !== "boolean" || data.analysis !== "." + operation ||
          data.request_sha256 !== digest || typeof data.revision !== "string" || !/^[0-9a-f]{64}$/.test(data.revision) ||
          typeof data.job !== "string" || !data.job.startsWith(operation + "-") || !/^[a-z]+-[a-z0-9_-]+$/.test(data.job) || !Array.isArray(data.warnings)) {
        fail("The returned details do not match this circuit. Run again from the local workspace.",
          "Unverified solver response");
        return;
      }
      const path = "Local records · runs/" + data.job + "/";
      if (!data.passed) {
        const failure = data.failure;
        if (!validFailure(failure) || typeof data.message !== "string" || "mapping" in data || "readings" in data || "points" in data) {
          fail("Unexpected failure report. Review the run records. " + path, "Unverified solver response");
          return;
        }
        const version = data.version ? " · ngspice " + data.version : "";
        fail(data.message, failureTitle(failure, timed, ac), " " + failureRecord(failure) + version +
          " · " + path + " · Circuit revision " + data.revision);
        const evidence = document.createElement("div");
        evidence.className = "dc-evidence";
        evidence.textContent = path + " · See Log for run details";
        results.append(failureActions(items, failure, locate, show, run), evidence);
        return;
      }
      let checked;
      try {
        if ("failure" in data) throw new Error("Conflicting solver status");
        checked = checkedResults(snapshot, digest, data, grid);
      } catch {
        fail("The returned readings do not match this circuit. Review the run records. " + path);
        return;
      }
      const count = data.warnings.length;
      const note = count ? count + (count === 1 ? " wiring warning" : " wiring warnings") + " · Review Checks" :
        "All layers · ngspice " + data.version;
      const title = ac ? "AC · " + checked.length + (checked.length === 1 ? " frequency" : " frequencies") :
        timed ? "Transient · " + checked.length + " samples" :
        grid ? grid.reference + " sweep · " + grid.count + " points" : name;
      const pulse = ac ? grid.reference + " · " + grid.spec.magnitude + (grid.reference[0].toUpperCase() === "V" ? " V " : " A ") + phaseLabel(grid.spec.phase_deg) + " · " : timed && grid.reference ? grid.reference + " pulse · " : "";
      const drive = (ac || timed) && grid.drive ? grid.reference + " " + grid.drive + " · " : "";
      message(count ? "warning" : "ready", title, pulse + note);
      const view = readingsTable(checked, updateProbes, grid);
      disposePlot = view.dispose;
      results.prepend(view.controls);
      results.append(...view.content);
      results.scrollTop = 0;
      updateProbes(checked[0]);
      const execution = data.analysis === ".ac" && data.executed !== data.command ?
        "Endpoints from " + data.executed + " · " : "";
      log("ready", name + " complete · ngspice " + data.version,
        (grid ? grid.command + " · " : "") + execution + drive + path + " · Circuit revision " + data.revision);
    } catch (error) {
      if (submitted && error instanceof DOMException && error.name === "TimeoutError") {
        fail("The workspace did not respond in time. Check the local process before retrying.",
          "Workspace response timed out");
      } else if (submitted) fail("Save your project, restart the local workspace and retry in its new tab.");
      else log("info", "Circuit changed during the run", "Run again with the current drawing.");
    } finally {
      busy(false);
    }
  }
  play.onclick = run;
  return { settings: analysis.settings, sweep: analysis.sweep, transient: analysis.transient, ac: analysis.ac, op: { label: "Run", run, disabled: () => play.disabled }, changed };
}
