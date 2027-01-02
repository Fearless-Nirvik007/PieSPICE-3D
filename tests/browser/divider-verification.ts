import { expect, type Page, type Request } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DCReport } from "../../editor/dc-results";
import type { Project } from "../../editor/project-format";

type Layers = 1 | 2;
const basePath = (layers: Layers) => layers === 1 ? "examples/one-layer-divider" : "examples/two-layer-divider";
const readProject = (path: string): Project => JSON.parse(readFileSync(path, "utf8"));
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tolerance = { relative: 1e-10, absolute_si: 1e-15 };
const limit = (expected: number) => Math.max(tolerance.absolute_si, tolerance.relative * Math.abs(expected));

// Expected circuit and readings are independent of the application's graph and solver code.
function verifyRun(circuit: Project["circuit"], report: DCReport, shunted: boolean, layers: Layers) {
  if (!report.passed) throw new Error(report.message);
  if (report.analysis !== ".op") throw new Error("Expected a DC operating point");
  const { mapping, readings, warnings, revision, job, version } = report;
  expect(job).toMatch(/^op-[a-z0-9_-]+$/);
  const folder = join("runs", job);
  const stored = JSON.parse(readFileSync(join(folder, "report.json"), "utf8"));
  expect(report).toEqual({ ...stored, request_sha256: report.request_sha256 });
  expect(JSON.parse(readFileSync(join(folder, "circuit.json"), "utf8"))).toEqual(circuit);
  expect(mapping.circuit_id).toBe(circuit.id);
  expect(mapping.revision).toBe(revision);
  expect(warnings).toEqual(shunted ? ["bypassed_resistor"] : []);
  const midpoint = shunted ? "0" : "N2";
  const lines = [
    "* PieSPICE 3D " + revision,
    "R1 N1 " + midpoint + " 10000",
    "R2 " + midpoint + " 0 30000",
    "V1 N1 0 DC 0.2", ".options filetype=ascii", ".op", ".end", "",
  ];
  expect(readFileSync(join(folder, "dc", "input.cir"), "ascii")).toBe(lines.join("\n"));
  expect(Object.keys(readings).sort()).toEqual(shunted ? ["i(v1)", "v(n1)"] : ["i(v1)", "v(n1)", "v(n2)"]);

  // The one-layer drawing was created separately, with different IDs and placement order.
  expect(circuit.components.map(p => p.reference).sort()).toEqual(["GND1", "R1", "R2", "V1"]);
  const byName = Object.fromEntries(circuit.components.map(p => [p.reference, p]));
  const { V1: source, GND1: ground, R1: upper, R2: lower } = byName;
  expect(circuit.layers).toHaveLength(layers);
  const [base, top = base] = circuit.layers;
  expect([source.layer_id, ground.layer_id, upper.layer_id, lower.layer_id]).toEqual([base.id, base.id, top.id, top.id]);
  const { voltage_by_id: links, devices } = mapping;
  const middleKey = shunted ? "0" : "v(n2)";
  const keys = ["v(n1)", "0", "0", "v(n1)", middleKey, middleKey, "0"];
  expect([source, ground, upper, lower].flatMap(p => p.terminals.map(pin => links[pin.id]))).toEqual(keys);
  expect(links[ground.id]).toBe("0");
  expect(circuit.vias).toHaveLength(layers === 1 ? 0 : 2);
  expect(circuit.junctions).toHaveLength(layers === 1 ? 0 : 4);
  for (const [index, via] of circuit.vias.entries()) {
    const key = index === 0 ? "v(n1)" : "0";
    expect(via.junction_ids.map(id => circuit.junctions.find(p => p.id === id)?.layer_id)).toEqual([base.id, top.id]);
    expect([via.id, ...via.junction_ids].map(id => links[id])).toEqual([key, key, key]);
  }
  if (layers === 1) {
    const [plus, minus] = source.terminals;
    const [a, b] = upper.terminals;
    const [c, d] = lower.terminals;
    const [g] = ground.terminals;
    const pairs = [[plus, a], [b, c], [d, g], [minus, g]];
    if (shunted) pairs.push([b, g]);
    expect(circuit.wires.map(w => [w.start_id, w.end_id])).toEqual(pairs.map(pair => pair.map(pin => pin.id)));
  }
  const wireKeys = layers === 1 ? ["v(n1)", middleKey, "0", "0"] : ["0", "v(n1)", middleKey, "0", "v(n1)", "0"];
  if (shunted) wireKeys.push("0");
  expect(circuit.wires.map(w => links[w.id])).toEqual(wireKeys);

  const v = devices[source.id], r1 = devices[upper.id], r2 = devices[lower.id];
  const checks: Record<string, { expected: number; observed: number; absolute_error: number }> = {};
  function compare(name: string, observed: number, expected: number) {
    const absolute_error = Math.abs(observed - expected);
    expect(absolute_error, name).toBeLessThanOrEqual(limit(expected));
    checks[name] = { expected, observed, absolute_error };
  }
  const current = 0.2 / (shunted ? 10_000 : 40_000);
  const mid = shunted ? 0 : 0.15;
  compare("supply_V", readings["v(n1)"], 0.2);
  // Ground has no independent vector. Verify its pin identity above before using zero.
  compare("midpoint_V", links[upper.terminals[1].id] === "0" ? 0 : readings["v(n2)"], mid);
  compare("source_A", readings["i(v1)"], -current);
  compare("V1_drop_V", v.voltage_v, 0.2);
  compare("V1_A", v.current_a, -current);
  compare("R1_drop_V", r1.voltage_v, shunted ? 0.2 : 0.05);
  compare("R2_drop_V", r2.voltage_v, mid);
  compare("R1_A", r1.current_a, current);
  compare("R2_A", r2.current_a, shunted ? 0 : current);
  compare("supply_KCL_A", v.current_a + r1.current_a, 0);
  if (!shunted) compare("midpoint_KCL_A", r1.current_a - r2.current_a, 0);
  compare("loop_KVL_V", v.voltage_v - r1.voltage_v - r2.voltage_v, 0);
  compare("net_power_W", [v, r1, r2].reduce((sum, p) => sum + p.current_a * p.voltage_v, 0), 0);
  return { job, version, revision, layers, warnings, checks };
}

async function solve(page: Page, project: Project, shunted: boolean, layers: Layers) {
  await button(page, "Check").click();
  await expect(page.locator("#check-summary")).toHaveText(shunted ? "0 errors · 1 warning" : "No wiring issues found");
  if (shunted) await expect(page.locator('[data-code="bypassed_resistor"]')).toContainText("R2");
  const pending = page.waitForResponse("**/ngspice/op");
  await button(page, "Run").click();
  const response = await pending;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toEqual(project.circuit);
  const run = verifyRun(project.circuit, await response.json(), shunted, layers);
  const rows = page.locator("#results-view tbody tr");
  await expect(rows).toHaveCount(shunted ? 2 : 3);
  await button(page, "Devices").click();
  await expect(rows.locator("td")).toHaveText([
    "R1", shunted ? "200 mV" : "50 mV", shunted ? "20 µA" : "5 µA", "1 → 2 · Ohm’s law",
    "R2", shunted ? "0 V" : "150 mV", shunted ? "0 A" : "5 µA", "1 → 2 · Ohm’s law",
    "V1", "200 mV", shunted ? "-20 µA" : "-5 µA", "+ → − · ngspice",
  ]);
  await button(page, "Probe").click();
  const probe = async (label: string, expected: string) => {
    await page.locator("#probe-target").selectOption({ label });
    await expect(page.locator("#probe-reading strong")).toHaveText(expected);
  };
  await probe("V · R1.2", shunted ? "0 V" : "150 mV");
  await probe("I · R2", shunted ? "0 A" : "5 µA");
  if (shunted) await probe(layers === 1 ? "V · W5" : "V · W7", "0 V");
  if (layers === 1) {
    await probe("I · V1", shunted ? "-20 µA" : "-5 µA");
    await button(page, "3D stack").click();
    await expect(page.locator("#projection .via")).toHaveCount(0);
    await expect(page.locator("#projection .source.probed")).toHaveCount(1);
    await expect(page.locator("#probe-reading strong")).toHaveText(shunted ? "-20 µA" : "-5 µA");
    await button(page, "2D layer").click();
  }
  await button(page, "Done").click();
  return run;
}

type Run = ReturnType<typeof verifyRun>;

function compareLayers(planar: Run, stack: Run) {
  expect(planar.revision).not.toBe(stack.revision);
  expect(planar.warnings).toEqual(stack.warnings);
  expect(planar.version).toBe(stack.version);
  expect(Object.keys(planar.checks)).toEqual(Object.keys(stack.checks));
  const differences: Record<string, number> = {};
  for (const [name, check] of Object.entries(planar.checks)) {
    const difference = Math.abs(check.observed - stack.checks[name].observed);
    expect(difference, name).toBeLessThanOrEqual(limit(check.expected));
    differences[name] = difference;
  }
  return differences;
}

async function open(page: Page, file: string, project: Project, layers: Layers) {
  await page.locator("#open-project").setInputFiles(file);
  await expect(page.locator("#project-name")).toHaveText(project.name);
  await expect(page.locator(layers === 1 ? "#plan-view" : "#stack-view")).toHaveAttribute("aria-pressed", "true");
  if (layers === 2) await page.locator("#layer-list").getByText("Layer 2").click();
}

async function addBypass(page: Page, layers: Layers) {
  // R1.2 to GND1.0 on one layer, or R1.2 to the upper return pad on the stack.
  const keys = layers === 1 ?
    ["Home", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowUp", "ArrowUp", "Enter", "r",
      "Home", "Shift+ArrowDown", "ArrowDown", "Enter"] :
    ["Home", "Shift+ArrowRight", "ArrowLeft", "ArrowUp", "Enter", "r",
      "Home", "ArrowLeft", "ArrowLeft", "Shift+ArrowDown", "Enter"];
  await page.locator("#place-wire").click();
  for (const key of keys) await page.keyboard.press(key);
  await expect(page.locator("#object-details")).toContainText(layers === 1 ? "R1.2 ↔ GND1.0" : "R1.2 ↔ Via 2.L2");
}

async function expectStale(page: Page) {
  await expect(page.locator("#results-view")).toContainText("Circuit changed");
  await expect(page.locator("#results-view table")).toHaveCount(0);
  await expect(button(page, "Probe")).toBeDisabled();
}

async function verifyShortBlocked(page: Page, example: Project, supplyPin: string) {
  // Negative control. Move only the link's start from the midpoint to the supply.
  // Grounding the supply must block submission, even after a successful solve.
  const short = structuredClone(example);
  short.circuit.wires.at(-1)!.start_id = supplyPin;
  const submissions: string[] = [];
  const track = (request: Request) => {
    if (request.url().endsWith("/ngspice/op")) submissions.push(request.url());
  };
  page.on("request", track);
  await page.locator("#open-project").setInputFiles({
    name: "short.piespice.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(short)),
  });
  await expectStale(page);
  await button(page, "Run").click();
  await expect(page.locator('#check-list [data-code="shorted_source"]')).toContainText("V1");
  page.off("request", track);
  expect(submissions).toEqual([]);
}

export async function verifyDivider(page: Page, layers: Layers) {
  const original = basePath(layers) + ".piespice.json";
  const bypass = basePath(layers) + "-bypass.piespice.json";
  const baseline = readProject(original);
  const example = readProject(bypass);
  await open(page, original, baseline, layers);
  const before = await solve(page, baseline, false, layers);
  await addBypass(page, layers);
  await expectStale(page);
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  const savedFile = await (await download).path();
  const edited = readProject(savedFile);
  const link = edited.circuit.wires.at(-1)!;
  const upper = baseline.circuit.components.find(p => p.reference === "R1")!;
  const ground = baseline.circuit.components.find(p => p.reference === "GND1")!;
  expect(link.start_id).toBe(upper.terminals[1].id);
  expect(link.end_id).toBe(layers === 1 ? ground.terminals[0].id : baseline.circuit.vias[1].junction_ids[1]);
  expect(edited.circuit).toEqual({ ...baseline.circuit, wires: [...baseline.circuit.wires, link] });
  // The distributed example was saved separately, so its new wire has its own UUID.
  expect(example.circuit).toEqual({
    ...baseline.circuit, wires: [...baseline.circuit.wires, { ...link, id: example.circuit.wires.at(-1)!.id }],
  });
  const after = await solve(page, edited, true, layers);
  expect(after.revision).not.toBe(before.revision);
  await button(page, "Undo").click();
  await expectStale(page);
  const undone = await solve(page, baseline, false, layers);
  expect(undone.revision).toBe(before.revision);
  await button(page, "Redo").click();
  await expectStale(page);
  await expect(page.locator("#unsaved")).toBeHidden();
  await expect(page.locator("#projection .wire")).toHaveCount(layers === 1 ? 5 : 7);
  await page.reload();
  await open(page, savedFile, edited, layers);
  const reopened = await solve(page, edited, true, layers);
  expect(reopened.revision).toBe(after.revision);
  await open(page, bypass, example, layers);
  const distributed = await solve(page, example, true, layers);
  const runs: Record<string, Run> = { before, after, undone, reopened, distributed };
  await verifyShortBlocked(page, example, upper.terminals[0].id);

  let absolute_differences;
  if (layers === 1) {
    for (const shunted of [false, true]) {
      const file = basePath(2) + (shunted ? "-bypass" : "") + ".piespice.json";
      const stack = readProject(file);
      expect(stack.circuit.id).not.toBe(baseline.circuit.id);
      await open(page, file, stack, 2);
      runs[shunted ? "stackBypass" : "stackSeries"] = await solve(page, stack, shunted, 2);
    }
    absolute_differences = {
      series: compareLayers(before, runs.stackSeries),
      bypass: compareLayers(distributed, runs.stackBypass),
    };
  }
  expect(new Set(Object.values(runs).map(r => r.job)).size).toBe(layers === 1 ? 7 : 5);
  mkdirSync("reports/divider", { recursive: true });
  const path = join("reports", "divider", before.job + ".json");
  const report = { tolerance, runs, shorted_source_blocked: true, absolute_differences };
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log((layers === 1 ? "One-layer comparison" : "Two-layer divider verification") + " passed · " + path);
}
