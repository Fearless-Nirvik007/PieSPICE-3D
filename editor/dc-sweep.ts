import { parameterForm, refreshSteps, type Steps } from "./parameters";
import { acForm, spectrum, type Spectrum } from "./ac";
import { definitions, parseSourceValue, parseVoltage } from "./components";
import { timeline, transientForm, type Timeline } from "./transient";
import type { WorkspaceObjects } from "./objects";

type Snapshot = ReturnType<WorkspaceObjects["snapshot"]>;
type Source = Snapshot["components"][number];
export type Sweep = { source_id: string; start: number; stop: number; step: number };
export type Grid = {
  kind: "dc";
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
  return { kind: "dc", spec, count, command, unit, reference: source.reference, tolerance };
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
  let active: Grid | Timeline | Spectrum | undefined;
  let steps: Steps | undefined;
  let circuitId = "";

  function refresh() {
    if (active) {
      const snapshot = items.snapshot();
      const grid = active.kind === "ac" ? spectrum(snapshot, active.spec) : active.kind === "tran" ? timeline(snapshot, active.spec) : sweepGrid(snapshot, active.spec);
      active = snapshot.id === circuitId && typeof grid !== "string" ? grid : undefined;
      if (!active) steps = undefined;
    }
    if (steps) {
      const snapshot = items.snapshot();
      const updated = refreshSteps(snapshot, steps, active);
      steps = snapshot.id === circuitId && typeof updated !== "string" ? updated : undefined;
    }
    const drive = active?.kind === "ac" ? " · " + active.reference + " " + active.drive : active?.kind === "tran" && active.reference ? " · " + active.reference + " pulse" : "";
    mode.textContent = active ? (active.kind === "ac" ? "AC · " : active.kind === "tran" ? "Transient · " : "DC sweep · ") +
      active.command + drive : "DC operating point · .op";
    if (steps) mode.textContent += " · " + steps.reference + " × " + steps.spec.values.length;
    play.title = steps ? "Run " + steps.command : active ? "Run " + active.command + " on all layers" : "Run DC operating point (.op) on all layers";
  }

  function open(mode?: "dc" | "tran" | "ac" | "step") {
    if (button.disabled) return;
    const snapshot = items.snapshot();
    const parts = sources(snapshot);
    kind.value = mode && mode !== "step" ? mode : active?.kind ?? "op";
    const readSteps = parameterForm(snapshot, steps, mode === "step" || (!mode && !!steps));
    const dcGrid = active?.kind === "dc" ? active : undefined;
    const readAC = acForm(snapshot, active?.kind === "ac" ? active : undefined);
    const readTransient = transientForm(snapshot, active?.kind === "tran" ? active : undefined);
    picker.replaceChildren();
    for (const p of parts) {
      const layer = snapshot.layers.find(l => l.id === p.layer_id)!;
      picker.add(new Option(p.reference + " · " + (p.kind === definitions.source.kind ? "Voltage" : "Current") +
        " · " + layer.name, p.id));
    }
    if (dcGrid) picker.value = dcGrid.spec.source_id;
    function fill(values: (string | number)[]) {
      inputs.forEach((input, i) => input.value = String(values[i]));
    }
    fill(dcGrid ? [dcGrid.spec.start, dcGrid.spec.stop, dcGrid.spec.step] : ["", "", ""]);
    document.getElementById("sweep-help")!.textContent = "";
    function validate(fromCommand = false): Grid | string | undefined {
      const dc = kind.value === "dc";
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
    let draft: Grid | Timeline | Spectrum | undefined;
    let draftSteps: Steps | undefined;
    let commandError = false;
    function update(target: EventTarget | null = null) {
      const ac = kind.value === "ac";
      document.getElementById("ac-fields")!.hidden = !ac;
      if (ac) submit.textContent = "Run AC";
      const isTime = kind.value === "tran";
      document.getElementById("tran-fields")!.hidden = !isTime;
      document.getElementById("sweep-fields")!.hidden = kind.value !== "dc";
      if (isTime) submit.textContent = "Run transient";
      if (target === command) commandError = true;
      else if ([picker, ...inputs].some(el => el === target)) commandError = false;
      const result = ac ? readAC(target) : isTime ? readTransient(target) : validate(commandError);
      if (target === command && typeof result !== "string") commandError = false;
      draft = typeof result === "string" ? undefined : result;
      const step = readSteps(target, draft);
      draftSteps = typeof step === "string" ? undefined : step;
      const invalid = typeof result === "string" || typeof step === "string";
      if (!ac && !isTime && target !== command && !commandError) command.value = draft?.command ?? "";
      if (step) submit.textContent = "Run parameter sweep";
      submit.disabled = invalid;
      summary.classList.toggle("invalid", invalid);
      summary.textContent = typeof result === "string" ? result : typeof step === "string" ? step :
        step ? step.spec.values.length + " runs · " + step.reference + " · " + (draft?.command ?? ".op") + " · All layers" : draft?.kind === "ac" ?
        draft.count + (draft.count === 1 ? " frequency" : " frequencies") + " · Magnitude and phase · All layers" : draft?.kind === "tran" ?
        (draft.reference ? draft.reference + " pulse" : "Constant sources") + " · Adaptive time steps · All layers" : draft ?
        draft.count + " points · Both endpoints included · All layers" : "One point · All layers · Source values as drawn";
    }
    form.oninput = event => {
      if (event.target === picker && draft?.kind === "dc" && draft.spec.source_id !== picker.value) {
        const next = parts.find(p => p.id === picker.value);
        if ((draft.unit === "V") !== (next?.kind === definitions.source.kind)) fill(["", "", ""]);
      }
      update(event.target);
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (submit.disabled || (kind.value !== "op" && !draft)) return;
      active = draft;
      steps = draftSteps;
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
    sweep: { label: "DC sweep", run: () => open("dc"), disabled },
    ac: { label: "AC analysis", run: () => open("ac"), disabled },
    transient: { label: "Transient", run: () => open("tran"), disabled },
    steps: { label: "Parameter sweep", run: () => open("step"), disabled },
    refresh, grid: () => active, parameters: () => steps,
  };
}
