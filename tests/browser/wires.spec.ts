import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";
import { createComponent } from "../../editor/components";
import { pinPoint, routePoints, terminal, type Pin } from "../../editor/wires";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function keys(page: Page, ...sequence: string[]) {
  for (const key of sequence) await page.keyboard.press(key);
}

async function place(page: Page, name: string, ...sequence: string[]) {
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  if (name !== "Ground") await page.locator("#component-value").fill(name === "Resistor" ? "10k" : "200mV");
  await button(page, "Choose position").click();
  await keys(page, "Home", ...sequence, "Enter");
}

async function pair(page: Page) {
  await page.goto(app);
  await place(page, "Voltage source", "Shift+ArrowLeft");
  await place(page, "Resistor", "Shift+ArrowRight");
}

async function pin(page: Page, selector: string, touch = false) {
  const box = (await page.locator(selector).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

const minus = ".source:not(.context) circle:last-of-type";
const first = ".resistor:not(.context) circle:first-of-type";

async function checkEndpoints(page: Page) {
  // A camera refit replaces every wire. Sample both geometries in one frame from the persistent SVG.
  const error = await page.locator("#projection").evaluate(svg => {
    const wire = svg.querySelector(".wire")!;
    const line = wire.querySelector("polyline")!;
    const points = Array.from(line.points);
    return Math.max(...["start", "end"].map((side, i) => {
      const id = wire.getAttribute("data-" + side);
      const circle = svg.querySelector<SVGCircleElement>('circle[data-id="' + id + '"]')!;
      const actual = points[i ? points.length - 1 : 0].matrixTransform(line.getScreenCTM()!);
      const bounds = circle.getBoundingClientRect();
      return Math.hypot(actual.x - bounds.x - bounds.width / 2, actual.y - bounds.y - bounds.height / 2);
    }));
  });
  expect(error).toBeLessThan(0.01);
}

test("crossing wires round-trip as two independent pin pairs, including on a hidden layer", () => {
  const stack = new LayerStack();
  const items = new WorkspaceObjects(stack);
  function add(x: number, y: number) {
    const p = { x, y, z: stack.active.z };
    const g = createComponent({ type: "ground", name: items.nextReference("GND") }, stack.active, p);
    expect(items.put(p, undefined, g)).toBe("");
    return items.pins.at(-1)!;
  }
  const a = add(-5, 0), b = add(5, 0), c = add(0, -5), d = add(0, 5);
  const route = (start: Pin) => ({ start, bends: [], xFirst: true });
  expect(items.connect(route(a), a)).toMatch(/different pin/);
  expect(items.connect(route(a), b)).toMatchObject({ name: "W1" });
  expect(items.connect(route(b), a)).toMatch(/already/);
  expect(items.connect(route(c), d)).toMatchObject({ name: "W2" });
  expect(routePoints(route(a), pinPoint(d))).toEqual([pinPoint(a), { x: 0, y: 0, z: 0 }, pinPoint(d)]);
  stack.add();
  items.syncLayers();
  const e = add(-5, 0);
  expect(items.connect(route(e), a)).toMatch(/active layer/);
  const f = add(5, 0);
  expect(items.connect(route(e), f)).toMatchObject({ name: "W3" });
  stack.toggleIsolation();
  expect(items.visibleWires(stack.visible)).toHaveLength(1);
  const data = items.snapshot();
  expect(data.wires.map(w => [w.start_id, w.end_id])).toEqual(
    [[a, b], [c, d], [e, f]].map(pair => pair.map(pin => terminal(pin).id)));
  expect(data).toMatchObject({ junctions: [], vias: [], nets: [] });
  const result = execFileSync("python", ["-c", [
    "import sys",
    "from core.circuit import Circuit",
    "from core.library import validate_library",
    "model = Circuit.from_json(sys.stdin.read())",
    "validate_library(model)",
    "print(model.to_json())",
  ].join("\n")], { input: JSON.stringify(data), encoding: "utf8" });
  expect(JSON.parse(result)).toEqual(data);
  items.remove();
  expect(items.connect(route(e), f)).toMatch(/active layer/);
  expect(items.snapshot().wires).toEqual(data.wires.slice(0, 2));
});

test("wire picks the intended polarity in 3D and follows both components through edits and view changes", async ({ page }) => {
  await pair(page);
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Wire", exact: true }).click();
  await pin(page, minus);
  await expect(page.locator("#grid-help")).toContainText("V1.-");
  await pin(page, first);
  const wire = page.locator(".wire");
  await expect(wire).toHaveAttribute("data-start", (await page.locator(minus).getAttribute("data-id"))!);
  await expect(wire).toHaveAttribute("data-end", (await page.locator(first).getAttribute("data-id"))!);
  const id = (await wire.getAttribute("data-id"))!;
  await checkEndpoints(page);
  await keys(page, "2");
  await expect(page.locator(".ruler")).toHaveCount(42);
  await checkEndpoints(page);
  await page.locator("#object-list").selectOption("V1");
  await keys(page, "r", "e");
  await page.locator("#component-name").fill("Vread");
  await button(page, "Apply changes").click();
  await expect(page.locator("#object-note")).toContainText("Vread.- ↔ R1.1");
  await checkEndpoints(page);
  await page.locator("#object-list").selectOption("R1");
  await keys(page, "m", "Shift+ArrowUp", "Enter", "3");
  await expect(page.locator(".ruler")).toHaveCount(0);
  await expect(wire).toHaveAttribute("data-id", id);
  await checkEndpoints(page);
  await expect(page.locator("circle.wired")).toHaveCount(2);
  await expect(button(page, "Run")).toBeDisabled();
});

test("keyboard route supports bends, backtracking, cancellation and rejected pin pairs", async ({ page }) => {
  await pair(page);
  const hint = page.locator("#grid-help");
  const path = page.locator(".wire-preview polyline:last-of-type");
  await keys(page, "l", "Home", "Enter");
  await expect(hint).toContainText("Choose a component pin");
  await keys(page, "ArrowLeft", "ArrowLeft", "ArrowLeft", "Enter", "Enter");
  await expect(hint).toContainText("different pin");
  await keys(page, "Shift+ArrowUp", "ArrowRight");
  const before = await path.getAttribute("points");
  await keys(page, "r");
  await expect(path).not.toHaveAttribute("points", before!);
  await keys(page, "Enter", "Home", "Backspace", "Escape");
  await expect(page.locator(".wire-preview, .wire")).toHaveCount(0);
  await keys(page, "l", "ArrowLeft", "ArrowLeft", "ArrowLeft", "Enter", "Shift+ArrowUp",
    "Enter", "Home", "ArrowRight", "ArrowRight", "ArrowRight", "Enter");
  await expect(page.locator(".wire.selected")).toHaveCount(1);
  expect(await page.locator(".wire polyline").last().evaluate(line =>
    (line as SVGPolylineElement).points.length)).toBe(4);
  await checkEndpoints(page);
  await keys(page, "l", "Enter", "Home", "ArrowLeft", "ArrowLeft", "ArrowLeft", "Enter");
  await expect(hint).toContainText("already joins");
  await keys(page, "Escape");
  await expect(page.locator(".wire")).toHaveCount(1);
});

test("wire selection, confirmed removal and shared pin cleanup preserve unrelated objects", async ({ page }) => {
  await pair(page);
  await place(page, "Ground", "Shift+ArrowDown");
  await button(page, "2D layer").click();
  await expect(page.locator(".ruler")).toHaveCount(42);
  for (const end of [first, ".ground circle"]) {
    await page.locator("#explorer-wire").click();
    await pin(page, minus);
    await pin(page, end);
  }
  await expect(page.locator(".wire")).toHaveCount(2);
  await page.locator("#object-list").selectOption("V1");
  await keys(page, "Delete");
  await expect(page.locator("#object-warning")).toContainText("2 attached wires");
  await button(page, "Cancel").click();
  await expect(page.locator(".wire")).toHaveCount(2);
  await page.locator("#object-list").selectOption("W2");
  await expect(button(page, "Move")).toBeDisabled();
  await expect(button(page, "Rotate")).toBeDisabled();
  await keys(page, "Delete");
  await expect(page.locator("#object-warning")).toContainText("V1.- ↔ GND1.0");
  await button(page, "Delete").click();
  await expect(page.locator(".wire")).toHaveCount(1);
  await expect(page.locator(".component")).toHaveCount(3);
  await pin(page, ".wire polyline:last-of-type");
  await expect(page.locator("#object-list")).toHaveValue("W1");
  await page.locator("#object-list").selectOption("R1");
  await keys(page, "Delete");
  await button(page, "Delete").click();
  await expect(page.locator(".wire, .wired")).toHaveCount(0);
  await expect(page.locator(".component")).toHaveCount(2);
  await button(page, "Undo").click();
  await expect(page.locator(".wire")).toHaveCount(1);
  await expect(page.locator("#object-list")).toHaveValue("R1");
  await button(page, "Undo").click();
  await expect(page.locator(".wire")).toHaveCount(2);
  await expect(page.locator("#object-list")).toHaveValue("W2");
  await button(page, "Undo").click();
  await expect(page.locator(".wire")).toHaveCount(1);
  await button(page, "Redo").click();
  await expect(page.locator("#object-list")).toHaveValue("W2");
  await button(page, "Redo").click();
  await expect(page.locator(".wire.selected")).toHaveCount(0);
  await expect(page.locator(".wire")).toHaveCount(1);
});

test("layer operations discard unfinished routes and remove only wires on the deleted layer", async ({ page }) => {
  await pair(page);
  await page.locator("#place-wire").click();
  await pin(page, minus);
  await pin(page, first);
  const base = (await page.locator(".wire").getAttribute("data-id"))!;
  await keys(page, "l", "Enter");
  await button(page, "Add layer").click();
  await expect(page.locator(".wire-preview")).toHaveCount(0);
  await expect(page.locator(".wire.context")).toHaveCount(1);
  await expect(page.locator("#place-wire")).toBeDisabled();
  await place(page, "Voltage source", "Shift+ArrowLeft");
  await place(page, "Resistor", "Shift+ArrowRight");
  await page.locator("#place-wire").click();
  await pin(page, minus);
  await pin(page, first);
  await expect(page.locator(".wire")).toHaveCount(2);
  await button(page, "Hide Layer 1").click();
  await expect(page.locator(".wire")).toHaveCount(1);
  await checkEndpoints(page);
  await button(page, "Delete layer").click();
  await expect(page.locator("#delete-warning")).toContainText("1 wire");
  await button(page, "Delete").click();
  await expect(page.locator(".wire")).toHaveAttribute("data-id", base);
  await expect(page.locator("#wire-count")).toContainText("1 wire");
  await page.reload();
  await expect(page.locator(".wire")).toHaveCount(0);
});

test("coincident pins require explicit choice and stay distinct until wired", async ({ page }) => {
  await page.goto(app);
  await place(page, "Resistor");
  await place(page, "Ground", "ArrowRight", "ArrowRight");
  await expect(page.locator(".wire")).toHaveCount(0);
  await keys(page, "l", "Enter");
  await expect(page.locator("#pin-dialog")).toBeVisible();
  await button(page, "Cancel").click();
  await expect(page.locator(".wire")).toHaveCount(0);
  await keys(page, "Enter");
  await button(page, "R1.2").click();
  await keys(page, "Enter");
  await button(page, "GND1.0").click();
  await expect(page.locator("#object-details")).toContainText("R1.2 ↔ GND1.0");
  await checkEndpoints(page);
  await page.locator("#object-list").selectOption("GND1");
  await keys(page, "m", "Shift+ArrowDown", "Enter");
  await checkEndpoints(page);
});

test("narrow touch wiring uses pin targets in the planar view", async ({ browser }) => {
  const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 320, height: 740 } });
  await pair(page);
  await button(page, "2D layer").tap();
  await page.locator("#place-wire").tap();
  await expect(page.locator(".ruler").first()).toBeAttached();
  await pin(page, minus, true);
  await pin(page, first, true);
  await expect(page.locator("#object-details")).toContainText("V1.- ↔ R1.1");
  await checkEndpoints(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.close();
});

test("four-wire divider preserves the drawn terminal pairs across camera changes", async ({ page }) => {
  await page.goto(app);
  await place(page, "Voltage source", "Shift+ArrowLeft", "Shift+r");
  await place(page, "Resistor", "Shift+ArrowRight", "Shift+ArrowUp", "Shift+r");
  await place(page, "Resistor", "Shift+ArrowRight", "Shift+ArrowDown", "Shift+r");
  await place(page, "Ground", "Shift+ArrowDown", "ArrowDown", "ArrowDown");
  const pins = await page.locator("g.component").evaluateAll(groups => Object.fromEntries(
    groups.flatMap(g => Array.from(g.querySelectorAll("circle")).map(p =>
      [g.querySelector(".value")!.textContent!.split(" ")[0] + "." + p.dataset.terminal, p.dataset.id]))));
  const pairs = [["V1.+", "R1.1"], ["R1.2", "R2.1"], ["R2.2", "GND1.0"], ["V1.-", "GND1.0"]];
  for (const pair of pairs) {
    await keys(page, "l");
    for (const name of pair) await pin(page, 'circle[data-id="' + pins[name] + '"]');
  }
  const expected = pairs.map(pair => pair.map(name => pins[name]));
  for (const key of ["2", "3"]) {
    await keys(page, key);
    await expect(page.locator(".ruler")).toHaveCount(key === "2" ? 42 : 0);
    const actual = await page.locator(".wire").evaluateAll(groups =>
      groups.map(g => [g.getAttribute("data-start"), g.getAttribute("data-end")]));
    expect(actual).toEqual(expected);
    await expect(page.locator(".wired")).toHaveCount(7);
  }
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
  await button(page, "2D layer").click();
  await page.locator("#netlist").click();
  expect(await page.locator("#netlist-text").textContent()).toBe(
    "* PieSPICE 3D\nR1 N1 N2 10000\nR2 N2 0 10000\nV1 N1 0 DC 0.2\n.end\n");
});
