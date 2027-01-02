import { expect, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DCReport } from "../../editor/dc-results";
import type { Project } from "../../editor/project-format";

const original = "examples/two-layer-divider.piespice.json";
const bypass = "examples/two-layer-divider-bypass.piespice.json";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tolerance = { relative: 1e-10, absolute_si: 1e-15 };

// Expected circuit and readings are independent of the application's graph and solver code.
function verifyRun(circuit: Project["circuit"], report: DCReport, shunted: boolean) {
  if (!report.passed) throw new Error(report.message);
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

  const [source, ground, upper, lower] = circuit.components;
  expect(circuit.components.map(p => p.reference)).toEqual(["V1", "GND1", "R1", "R2"]);
  const [base, top] = circuit.layers;
  expect(circuit.layers).toHaveLength(2);
  expect(circuit.components.map(p => p.layer_id)).toEqual([base.id, base.id, top.id, top.id]);
  const { voltage_by_id: links, devices } = mapping;
  const middleKey = shunted ? "0" : "v(n2)";
  const keys = ["v(n1)", "0", "0", "v(n1)", middleKey, middleKey, "0"];
  expect(circuit.components.flatMap(p => p.terminals.map(pin => links[pin.id]))).toEqual(keys);
  expect(links[ground.id]).toBe("0");
  expect(circuit.vias).toHaveLength(2);
  for (const [index, via] of circuit.vias.entries()) {
    const key = index === 0 ? "v(n1)" : "0";
    expect(via.junction_ids.map(id => circuit.junctions.find(p => p.id === id)?.layer_id)).toEqual([base.id, top.id]);
    expect([via.id, ...via.junction_ids].map(id => links[id])).toEqual([key, key, key]);
  }
  const wireKeys = ["0", "v(n1)", middleKey, "0", "v(n1)", "0"];
  if (shunted) wireKeys.push("0");
  expect(circuit.wires.map(w => links[w.id])).toEqual(wireKeys);

  const v = devices[source.id], r1 = devices[upper.id], r2 = devices[lower.id];
  const checks: Record<string, { expected: number; observed: number; absolute_error: number }> = {};
  function compare(name: string, observed: number, expected: number) {
    const absolute_error = Math.abs(observed - expected);
    expect(absolute_error, name).toBeLessThanOrEqual(
      Math.max(tolerance.absolute_si, tolerance.relative * Math.abs(expected)));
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
  return { job, version, revision, warnings, checks };
}

async function solve(page: Page, project: Project, shunted: boolean) {
  await button(page, "Check").click();
  await expect(page.locator("#check-summary")).toHaveText(shunted ? "0 errors · 1 warning" : "No wiring issues found");
  if (shunted) await expect(page.locator('[data-code="bypassed_resistor"]')).toContainText("R2");
  const pending = page.waitForResponse("**/ngspice/op");
  await button(page, "Run").click();
  const response = await pending;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toEqual(project.circuit);
  const run = verifyRun(project.circuit, await response.json(), shunted);
  const rows = page.locator("#results-view tbody tr");
  await expect(rows).toHaveCount(shunted ? 2 : 3);
  await button(page, "Devices").click();
  await expect(rows).toHaveText(shunted ? [
    "R1200 mV20 µA1 → 2 · Ohm’s law", "R20 V0 A1 → 2 · Ohm’s law", "V1200 mV-20 µA+ → − · ngspice",
  ] : [
    "R150 mV5 µA1 → 2 · Ohm’s law", "R2150 mV5 µA1 → 2 · Ohm’s law", "V1200 mV-5 µA+ → − · ngspice",
  ]);
  await button(page, "Probe").click();
  const probe = async (label: string, expected: string) => {
    await page.locator("#probe-target").selectOption({ label });
    await expect(page.locator("#probe-reading strong")).toHaveText(expected);
  };
  await probe("V · R1.2", shunted ? "0 V" : "150 mV");
  await probe("I · R2", shunted ? "0 A" : "5 µA");
  if (shunted) await probe("V · W7", "0 V");
  await button(page, "Done").click();
  return run;
}

export async function verifyDivider(page: Page) {
  const baseline: Project = JSON.parse(readFileSync(original, "utf8"));
  const example: Project = JSON.parse(readFileSync(bypass, "utf8"));
  const open = async (file: string, project: Project) => {
    await page.locator("#open-project").setInputFiles(file);
    await expect(page.locator("#project-name")).toHaveText(project.name);
    await expect(page.locator("#stack-view")).toHaveAttribute("aria-pressed", "true");
    await page.locator("#layer-list").getByText("Layer 2").click();
  };
  const stale = async () => {
    await expect(page.locator("#results-view")).toContainText("Circuit changed");
    await expect(page.locator("#results-view table")).toHaveCount(0);
    await expect(button(page, "Probe")).toBeDisabled();
  };
  await open(original, baseline);
  const before = await solve(page, baseline, false);
  // From R1.2 (4,1) to the upper return contact (-2,-5), with the horizontal leg first.
  await page.locator("#place-wire").click();
  for (const key of ["Home", "Shift+ArrowRight", "ArrowLeft", "ArrowUp", "Enter", "r",
    "Home", "ArrowLeft", "ArrowLeft", "Shift+ArrowDown", "Enter"]) await page.keyboard.press(key);
  await expect(page.locator("#object-details")).toContainText("R1.2 ↔ Via 2.L2");
  await stale();
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  const savedFile = await (await download).path();
  const edited: Project = JSON.parse(readFileSync(savedFile, "utf8"));
  const w7 = edited.circuit.wires.at(-1)!;
  expect(w7.start_id).toBe(baseline.circuit.components[2].terminals[1].id);
  expect(w7.end_id).toBe(baseline.circuit.vias[1].junction_ids[1]);
  expect(edited.circuit).toEqual({ ...baseline.circuit, wires: [...baseline.circuit.wires, w7] });
  // The distributed example was saved separately, so its new wire has its own UUID.
  expect(example.circuit).toEqual({
    ...baseline.circuit, wires: [...baseline.circuit.wires, { ...w7, id: example.circuit.wires.at(-1)!.id }],
  });
  const after = await solve(page, edited, true);
  expect(after.revision).not.toBe(before.revision);
  await button(page, "Undo").click();
  await stale();
  const undone = await solve(page, baseline, false);
  expect(undone.revision).toBe(before.revision);
  await button(page, "Redo").click();
  await stale();
  await expect(page.locator("#unsaved")).toBeHidden();
  await expect(page.locator("#projection .wire")).toHaveCount(7);
  await page.reload();
  await open(savedFile, edited);
  const reopened = await solve(page, edited, true);
  expect(reopened.revision).toBe(after.revision);
  await open(bypass, example);
  const distributed = await solve(page, example, true);
  const runs = { before, after, undone, reopened, distributed };
  expect(new Set(Object.values(runs).map(r => r.job)).size).toBe(5);
  // Negative control. Move only W7's start from the midpoint to the supply.
  // Grounding the supply must block submission, even after a successful solve.
  const short = structuredClone(example);
  short.circuit.wires.at(-1)!.start_id = baseline.circuit.components[2].terminals[0].id;
  const submissions: string[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/ngspice/op")) submissions.push(request.url());
  });
  await page.locator("#open-project").setInputFiles({
    name: "short.piespice.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(short)),
  });
  await stale();
  await button(page, "Run").click();
  await expect(page.locator('#check-list [data-code="shorted_source"]')).toContainText("V1");
  expect(submissions).toEqual([]);

  mkdirSync("reports/divider", { recursive: true });
  const path = join("reports", "divider", before.job + ".json");
  writeFileSync(path, JSON.stringify({ tolerance, runs, shorted_source_blocked: true }, null, 2) + "\n", { flag: "wx" });
  console.log("Two-layer divider verification passed · " + path);
}
