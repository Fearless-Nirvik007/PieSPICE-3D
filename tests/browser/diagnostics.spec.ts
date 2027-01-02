import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createComponent } from "../../editor/components";
import { checkCircuit } from "../../editor/diagnostics";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const issue = (page: Page, code: string) => page.locator('#check-list [data-code="' + code + '"]');
const report = (page: Page) => page.locator("#check-summary");

function pythonReports(data: string) {
  const result = execFileSync("python", ["-c", [
    "import dataclasses, json, sys",
    "from core.circuit import Circuit",
    "from core.diagnostics import check_circuit",
    "models = [Circuit.from_json(json.dumps(s)) for s in json.load(sys.stdin)]",
    "print(json.dumps([[dataclasses.asdict(i) for i in check_circuit(m)] for m in models]))",
  ].join("\n")], { input: data, encoding: "utf8" });
  return JSON.parse(result);
}

async function point(page: Page, x: number, y: number) {
  await page.keyboard.press("Home");
  for (const [n, key] of [[x, x < 0 ? "ArrowLeft" : "ArrowRight"], [y, y < 0 ? "ArrowDown" : "ArrowUp"]] as const) {
    for (let i = 0; i < Math.abs(n); i++) await page.keyboard.press(key);
  }
  await page.keyboard.press("Enter");
}

async function part(page: Page, name: string, x: number, y: number, value?: string) {
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  if (value) await page.locator("#component-value").fill(value);
  await button(page, "Choose position").click();
  if (value) await page.keyboard.press("Shift+r");
  await point(page, x, y);
}

async function wire(page: Page, x: number, y: number, u: number, v: number) {
  await page.locator("#place-wire").click();
  await point(page, x, y);
  await point(page, u, v);
}

test("check reopens output, ignores previews and leaves solver views alone", async ({ page }) => {
  await page.goto(app);
  await button(page, "Output").click();
  await button(page, "Circuit").click();
  await page.getByRole("menuitem", { name: "Check connections" }).click();
  await expect(page.locator("#checks")).toBeFocused();
  await expect(issue(page, "no_devices")).toHaveCount(1);
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Resistor", exact: true }).click();
  await page.locator("#component-value").fill("10k");
  await button(page, "Choose position").click();
  await button(page, "Check").click();
  await expect(issue(page, "no_devices")).toHaveCount(1);
  await page.locator("#grid").press("Enter");
  await expect(issue(page, "missing_ground")).toHaveCount(1);
  await expect(report(page)).toHaveText("1 error · 2 warnings");
  await page.setViewportSize({ width: 320, height: 760 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.locator("#log").click();
  await expect(page.getByRole("tabpanel")).toHaveText("No solver messages");
  await page.locator("#results").click();
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
  await expect(page.locator(".tools .run")).toBeDisabled();
});

test("two-layer divider flags a hidden island and clears after both via wires are added", async ({ page }) => {
  await page.goto(app);
  await part(page, "Voltage source", -6, 0, "200mV");
  await part(page, "Ground", -6, -5);
  await wire(page, -6, -2, -6, -5);
  await button(page, "Add layer").click();
  for (const y of [5, -5]) {
    await page.locator("#place-via").click();
    await button(page, "Choose position").click();
    await point(page, -2, y);
  }
  await part(page, "Resistor", 4, 3, "10k");
  await part(page, "Resistor", 4, -3, "30k");
  await wire(page, -2, 5, 4, 5);
  await wire(page, 4, 1, 4, -1);
  await wire(page, 4, -5, -2, -5);
  await button(page, "Hide Layer 2").click();
  await button(page, "Check").click();
  await expect(button(page, "Show Layer 2")).toBeVisible();
  await expect(report(page)).toHaveText("1 error · 5 warnings");
  await expect(issue(page, "unused_contact")).toHaveCount(2);
  await issue(page, "floating_island").getByRole("button").click();
  await expect(page.locator("#object-list")).toHaveValue("R1");
  await expect(page.locator(".via.traced")).toHaveCount(1);
  await expect(page.locator(".component circle.traced")).toHaveAttribute("data-terminal", "1");
  await issue(page, "unused_contact").first().getByRole("button").click();
  await expect(page.locator("#object-list")).toHaveValue("Via 1");
  await wire(page, -6, 2, -2, 5);
  await expect(report(page)).toHaveText("0 errors · 2 warnings");
  await wire(page, -2, -5, -6, -5);
  await expect(report(page)).toHaveText("No wiring issues found");
  await expect(page.locator("#check-list li")).toHaveCount(0);
  await button(page, "2D layer").click();
  await button(page, "Isolate").click();
  await expect(report(page)).toHaveText("No wiring issues found");
  await page.locator("#object-list").selectOption("W6");
  await page.locator("#grid").press("Delete");
  await page.locator("#confirm-object").click();
  await expect(report(page)).toHaveText("0 errors · 2 warnings");
  await button(page, "Undo").click();
  await expect(report(page)).toHaveText("No wiring issues found");
  await expect(button(page, "Restore")).toBeVisible();
  await button(page, "Redo").click();
  await expect(report(page)).toHaveText("0 errors · 2 warnings");
});

test("a grounded single-layer source changes from shorted to redundant when edited", async ({ page }) => {
  await page.goto(app);
  await button(page, "2D layer").click();
  await part(page, "Voltage source", 0, 0, "-0.2V");
  await part(page, "Ground", 0, -5);
  await wire(page, 0, -2, 0, -5);
  await wire(page, 0, 2, 0, -2);
  await page.locator("#checks").click();
  await expect(report(page)).toHaveText("1 error · 0 warnings");
  await issue(page, "shorted_source").getByRole("button").click();
  await page.keyboard.press("e");
  await page.locator("#component-value").fill("0");
  await button(page, "Apply changes").click();
  await expect(issue(page, "shorted_source")).toHaveCount(0);
  await expect(issue(page, "redundant_source")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(issue(page, "shorted_source")).toHaveCount(1);
  await page.keyboard.press("Control+y");
  await expect(issue(page, "redundant_source")).toHaveCount(1);
});

test("the Python and editor reports agree on source loops, bypasses and unused conductors", () => {
  const stack = new LayerStack();
  const items = new WorkspaceObjects(stack);
  const point = { x: 0, y: 0, z: 0 };
  const add = (name: string, x: number) => {
    const component = createComponent(name.startsWith("V") ? { type: "source", name, volts: 1 } :
      name.startsWith("R") ? { type: "resistor", name, ohms: 100 } : { type: "ground", name },
      stack.active, { ...point, x });
    expect(items.put({ ...point, x }, undefined, component)).toBe("");
    return component.terminals.map(t => t.id);
  };
  const [a, b] = add("V1", -5), [c, d] = add("V2", 0), [e, f] = add("R1", 5);
  const [g] = add("GND1", 9);
  const j = crypto.randomUUID();
  const snapshot = items.snapshot();
  snapshot.junctions.push({ id: j, x: 1, y: 5, layer_id: stack.active.uuid });
  const wire = (start_id: string, end_id: string) => snapshot.wires.push({ id: crypto.randomUUID(), start_id, end_id });
  const cases = [structuredClone(snapshot)];
  wire(a, c); wire(b, d); wire(b, g); wire(e, f); wire(e, g);
  cases.push(structuredClone(snapshot));
  wire(a, j);
  cases.push(structuredClone(snapshot));
  wire(c, d);
  cases.push(structuredClone(snapshot));
  const data = JSON.stringify(cases);
  const reports = cases.map(model => checkCircuit(model));
  expect(JSON.stringify(cases)).toBe(data);
  expect(reports[1].map(d => d.code)).toEqual(["source_loop", "bypassed_resistor", "unused_net"]);
  expect(reports[2].map(d => d.code)).toContain("dangling_junction");
  expect(reports).toEqual(pythonReports(data));
});

test("capacitor plates need DC paths and ideal inductor loops block export", async ({ page }) => {
  await page.goto(app);
  await button(page, "2D layer").click();
  await part(page, "Capacitor", -4, 0, "100 nF");
  await part(page, "Ground", 0, -5);
  await wire(page, -4, -2, 0, -5);
  await button(page, "Check").click();
  await expect(issue(page, "floating_island")).toContainText("C1.1");
  await part(page, "Inductor", 0, 0, "10u");
  await wire(page, -4, 2, 0, 2);
  await wire(page, 0, -2, 0, -5);
  await expect(report(page)).toHaveText("No wiring issues found");
  await part(page, "Voltage source", 4, 0, "1V");
  await wire(page, 0, 2, 4, 2);
  await wire(page, 0, -2, 4, -2);
  await expect(issue(page, "source_loop")).toContainText("inductor");
  await page.locator("#netlist").click();
  await expect(page.locator("#netlist-text")).toBeEmpty();
  await wire(page, 0, 2, 0, -2);
  await button(page, "Check").click();
  for (const code of ["shorted_source", "shorted_inductor", "bypassed_capacitor"]) {
    await expect(issue(page, code)).toHaveCount(1);
  }
});

test("controlled source feedback agrees with Python on voltage constraints and floating sense inputs", () => {
  const stack = new LayerStack();
  const items = new WorkspaceObjects(stack);
  const point = { x: 0, y: 0, z: 0 };
  const v = createComponent({ type: "source", name: "V1", volts: 1 }, stack.active, point);
  const h = createComponent({ type: "ccvs", name: "H1", gain: 1000, controlId: v.id }, stack.active, point);
  const g = createComponent({ type: "ground", name: "GND1" }, stack.active, point);
  const a = createComponent({ type: "vccs", name: "G1", gain: 1 }, stack.active, point);
  const b = createComponent({ type: "vccs", name: "G2", gain: 1 }, stack.active, point);
  for (const [index, part] of [v, h, g, a, b].entries()) {
    expect(items.put({ ...point, x: 4 * index - 8 }, undefined, part)).toBe("");
  }
  const snapshot = items.snapshot();
  function link(p: { id: string }, q: { id: string }) {
    snapshot.wires.push({ id: crypto.randomUUID(), start_id: p.id, end_id: q.id });
  }
  link(v.terminals[0], h.terminals[0]);
  for (const part of [v, h, a, b]) link(part.terminals[1], g.terminals[0]);
  for (const part of [a, b]) link(part.terminals[3], g.terminals[0]);
  link(a.terminals[0], b.terminals[2]);
  const cases = [structuredClone(snapshot)];
  link(b.terminals[0], a.terminals[2]);
  cases.push(structuredClone(snapshot));
  snapshot.components.find(p => p.id === h.id)!.parameters[0].value_si = 0;
  cases.push(snapshot);
  const reports = cases.map(model => checkCircuit(model));
  expect(reports[0].map(d => d.code)).toContain("floating_island");
  expect(reports[1]).toEqual([]);
  expect(reports[2].map(d => d.code)).toEqual(["source_loop"]);
  expect(reports).toEqual(pythonReports(JSON.stringify(cases)));
});
