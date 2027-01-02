import { definitions, parseSourceValue, parseVoltage } from "./components";
import type { WorkspaceObjects } from "./objects";

type Snapshot = ReturnType<WorkspaceObjects["snapshot"]>;
type Source = Snapshot["components"][number];
export type Sweep = { source_id: string; start: number; stop: number; step: number };
export type Grid = {
  spec: Sweep; count: number; command: string; unit: string; reference: string; tolerance: number;
};

function sources(snapshot: Snapshot) {
  return snapshot.components.filter(p => p.kind === definitions.source.kind || p.kind === definitions.current.kind);
}

export function sweepGrid(snapshot: Snapshot, spec: Sweep): Grid | string {
  const source = sources(snapshot).find(p => p.id === spec.source_id);
  if (!source) return "Select an independent voltage or current source.";
  const { start, stop, step } = spec;
  if ([start, stop, step].some(v => !Number.isFinite(v) || (v !== 0 && Math.abs(v) < 1e-30))) {
    return "Use zero or a magnitude of at least 1e-30 in SI units.";
  }
  if (start === stop) return "Choose different start and stop values.";
  if (step * (stop - start) <= 0) return "Use a nonzero step toward the stop value.";
  const intervals = (stop - start) / step;
  const count = Math.round(intervals) + 1;
  if (count < 2 || count > 1001) return "Choose a step that gives 2 to 1,001 points.";
  if (Math.abs(intervals - Math.round(intervals)) > 1e-9) return "Choose a step that reaches the stop value exactly.";
  const scale = Math.max(Math.abs(start), Math.abs(stop), Math.abs(step));
  const tolerance = 4 * count * 2 ** (Math.floor(Math.log2(scale)) - 52);
  if (Math.abs(start + (count - 1) * step - stop) > tolerance) return "Choose a step that reaches the stop value exactly.";
  if (tolerance > Math.abs(step) * 1e-4) return "Increase the step relative to the bias.";
  const size = snapshot.components.reduce((n, p) => n + 1 + p.terminals.length, 0) +
    snapshot.wires.length + snapshot.junctions.length + snapshot.vias.length;
  if (size * count > 150000) return "Too many results for this circuit. Reduce the number of points.";
  const command = [".dc", source.reference, start, stop, step].join(" ");
  const unit = source.kind === definitions.source.kind ? "V" : "A";
  return { spec, count, command, unit, reference: source.reference, tolerance };
}

function parseRange(source: Source, tokens: string[]): Sweep | string {
  const values = [];
  for (const token of tokens) {
    const value = source.kind === definitions.source.kind ? parseVoltage(token) : parseSourceValue("current", token);
    if (typeof value === "string") return value;
    values.push(value);
  }
  return { source_id: source.id, start: values[0], stop: values[1], step: values[2] };
}

export function installAnalysis(items: WorkspaceObjects, play: HTMLButtonElement, run: () => void) {
  const button = document.querySelector<HTMLButtonElement>("#analysis-settings")!;
  const dialog = document.querySelector<HTMLDialogElement>("#analysis-dialog")!;
  const form = document.querySelector<HTMLFormElement>("#analysis-form")!;
  const kind = document.querySelector<HTMLSelectElement>("#analysis-kind")!;
  const picker = document.querySelector<HTMLSelectElement>("#sweep-source")!;
  const inputs = ["start", "stop", "step"].map(key => document.querySelector<HTMLInputElement>("#sweep-" + key)!);
  const command = document.querySelector<HTMLInputElement>("#sweep-command")!;
  const submit = document.querySelector<HTMLButtonElement>("#analysis-run")!;
  const summary = document.getElementById("analysis-summary")!;
  const mode = document.getElementById("analysis-mode")!;
  let active: Grid | undefined;
  let circuitId = "";

  function refresh() {
    if (active) {
      const snapshot = items.snapshot();
      const grid = sweepGrid(snapshot, active.spec);
      active = snapshot.id === circuitId && typeof grid !== "string" ? grid : undefined;
    }
    mode.textContent = active ? "DC sweep · " + active.command : "DC operating point · .op";
    play.title = active ? "Run " + active.command + " on all layers" : "Run DC operating point (.op) on all layers";
  }

  function open(sweep = false) {
    if (button.disabled) return;
    const snapshot = items.snapshot();
    const parts = sources(snapshot);
    kind.value = sweep || active ? "dc" : "op";
    picker.replaceChildren();
    for (const p of parts) {
      const layer = snapshot.layers.find(l => l.id === p.layer_id)!;
      picker.add(new Option(p.reference + " · " + (p.kind === definitions.source.kind ? "Voltage" : "Current") +
        " · " + layer.name, p.id));
    }
    if (active) picker.value = active.spec.source_id;
    function fill(values: (string | number)[]) {
      inputs.forEach((input, i) => input.value = String(values[i]));
    }
    fill(active ? [active.spec.start, active.spec.stop, active.spec.step] : ["", "", ""]);
    document.getElementById("sweep-help")!.textContent = "";
    function validate(fromCommand = false): Grid | string | undefined {
      const dc = kind.value === "dc";
      document.getElementById("sweep-fields")!.hidden = !dc;
      submit.textContent = dc ? "Run sweep" : "Run operating point";
      if (!dc) return;
      if (!parts.length) return "Place an independent voltage or current source before sweeping.";
      if (fromCommand) {
        const tokens = command.value.trim().split(/\s+/);
        if (tokens.length !== 5 || tokens[0].toLowerCase() !== ".dc") return "Enter .dc source start stop step on one line.";
        const selected = parts.find(p => p.reference.toLowerCase() === tokens[1].toLowerCase());
        if (!selected) return "Use the name of an independent source in this circuit.";
        picker.value = selected.id;
        // SPICE suffix M means milli. Use Meg for mega in the directive.
        fill(tokens.slice(2).map(t => t.replace(/M(?=[AV]?$)/, "m")));
      }
      const part = parts.find(p => p.id === picker.value)!;
      const volts = part.kind === definitions.source.kind;
      document.getElementById("sweep-help")!.textContent = volts ?
        "Volts · Try 0, 1 and 100mV. Use a negative step to sweep down." :
        "Amperes · Try 0, 1mA and 100uA. Use a negative step to sweep down.";
      const spec = parseRange(part, inputs.map(i => i.value));
      return typeof spec === "string" ? spec : sweepGrid(snapshot, spec);
    }
    let draft: Grid | undefined;
    function update(fromCommand = false) {
      const result = validate(fromCommand);
      const invalid = typeof result === "string";
      draft = invalid ? undefined : result;
      if (!fromCommand) command.value = draft?.command ?? "";
      submit.disabled = invalid;
      summary.classList.toggle("invalid", invalid);
      summary.textContent = invalid ? result : draft ?
        draft.count + " points · Both endpoints included · All layers" : "One point · All layers · Source values as drawn";
    }
    form.oninput = event => {
      if (event.target === picker && draft && draft.spec.source_id !== picker.value) {
        const next = parts.find(p => p.id === picker.value);
        if ((draft.unit === "V") !== (next?.kind === definitions.source.kind)) fill(["", "", ""]);
      }
      update(event.target === command);
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (submit.disabled || (kind.value === "dc" && !draft)) return;
      active = draft;
      circuitId = snapshot.id;
      refresh();
      dialog.close();
      run();
    };
    update();
    dialog.showModal();
  }
  document.getElementById("analysis-cancel")!.onclick = () => dialog.close();
  button.onclick = () => open();
  const disabled = () => button.disabled;
  return {
    settings: { label: "Analysis settings", run: () => open(), disabled },
    sweep: { label: "DC sweep", run: () => open(true), disabled },
    refresh, grid: () => active,
  };
}
