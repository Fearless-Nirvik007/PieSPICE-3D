import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";
import { createComponent } from "../../editor/components";
import { checkCircuit } from "../../editor/diagnostics";
import { extractNodes } from "../../editor/connectivity";
import { pinPoint, routePoints, terminal, type Pin } from "../../editor/wires";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const summary = (page: Page) => page.locator("#net-summary");
const members = (page: Page) => page.locator("#net-members");

async function point(page: Page, x: number, y: number) {
  await page.keyboard.press("Home");
  for (const [n, key] of [[x, x < 0 ? "ArrowLeft" : "ArrowRight"], [y, y < 0 ? "ArrowDown" : "ArrowUp"]] as const) {
    for (let i = 0; i < Math.abs(n); i++) await page.keyboard.press(key);
  }
  await page.keyboard.press("Enter");
}

async function junction(page: Page, x: number, y: number) {
  await page.locator("#place-junction").click();
  await point(page, x, y);
}

async function wire(page: Page, x: number, y: number, u: number, v: number) {
  await page.locator("#place-wire").click();
  await point(page, x, y);
  await point(page, u, v);
}

function comparePython(items: WorkspaceObjects) {
  const snapshot = items.snapshot();
  const data = JSON.stringify(snapshot);
  const nodes = extractNodes(snapshot);
  expect(JSON.stringify(snapshot)).toBe(data);
  const result = execFileSync("python", ["-c", [
    "import dataclasses, json, sys",
    "from core.circuit import Circuit",
    "from core.connectivity import extract_nodes",
    "from core.diagnostics import check_circuit",
    "model = Circuit.from_json(sys.stdin.read())",
    "print(json.dumps([[dataclasses.asdict(n) for n in group] for group in (extract_nodes(model), check_circuit(model))]))",
  ].join("\n")], { input: data, encoding: "utf8" });
  expect([nodes, checkCircuit(snapshot)]).toEqual(JSON.parse(result));
  return nodes;
}

test("Python and TypeScript connectivity agree on divider groups, bypassed layers and a cut wire", () => {
  const stack = new LayerStack();
  const items = new WorkspaceObjects(stack);
  const base = stack.active;
  const link = (start: Pin, end: Pin) => {
    const wire = items.connect({ start, bends: [], xFirst: true }, end);
    if (typeof wire === "string") throw new Error(wire);
    return wire;
  };
  function part(x: number, y: number, name: string) {
    const p = { x, y, z: stack.active.z };
    const component = createComponent(name.startsWith("V") ? { type: "source", name, volts: 0.2 } :
      name.startsWith("R") ? { type: "resistor", name, ohms: 10000 } : { type: "ground", name }, stack.active, p);
    expect(items.put(p, undefined, component)).toBe("");
    return items.pins.filter(pin => pin.part.name === name);
  }
  const [pos, neg] = part(-5, 0, "V1");
  const [a, b] = part(5, 0, "R1");
  const [g] = part(0, -5, "GND1");
  link(pos, a);
  link(neg, g);
  stack.add();
  items.syncLayers();
  const p = { x: 0, y: 5, z: stack.active.z };
  expect(items.insertJunction(p, [])).toBe("");
  const skipped = items.pins[0];
  stack.add();
  items.syncLayers();
  const [c, d] = part(0, 0, "R2");
  const [ground] = part(0, -5, "GND2");
  const top = { ...p, z: stack.active.z };
  const via = items.viaDraft([base, stack.active], top);
  expect(items.put(top, undefined, via)).toBe("");
  link(c, { part: via, index: 0 });
  link(d, ground);
  stack.select(base);
  items.syncLayers();
  const bridge = link(b, { part: via.via.contacts[0], index: 0 });
  stack.toggleIsolation();
  const nodes = comparePython(items);
  const id = (p: Pin) => terminal(p).id;
  expect(nodes).toHaveLength(4);
  expect(nodes.find(n => n.is_ground)?.endpoint_ids).toEqual([neg, g, d, ground].map(id).sort());
  expect(nodes.find(n => n.via_ids.length)?.endpoint_ids).toEqual(
    [id(b), id(c), ...via.via.contacts.map(pad => pad.id)].sort());
  expect(nodes.some(n => n.endpoint_ids.length === 1 && n.endpoint_ids[0] === id(skipped))).toBe(true);
  expect(nodes.some(n => n.endpoint_ids.join() === [id(pos), id(a)].sort().join())).toBe(true);
  items.removeWire(bridge);
  const split = comparePython(items);
  expect(split).toHaveLength(5);
  expect(split.find(n => n.via_ids.length)?.endpoint_ids).not.toContain(id(b));
});

test("splitting an elbow keeps the drawn legs and rejects unrelated wires atomically", () => {
  const items = new WorkspaceObjects(new LayerStack());
  const start = { x: -6, y: 4, z: 0 }, bend = { x: 4, y: 4, z: 0 }, end = { x: 4, y: -4, z: 0 };
  for (const p of [start, end]) expect(items.insertJunction(p, [])).toBe("");
  const connected = items.connect({ start: items.pins[0], xFirst: true, bends: [] }, items.pins[1]);
  expect(connected).toMatchObject({ name: "W1" });
  const original = items.snapshot();
  expect(items.insertJunction({ x: 0, y: 0, z: 0 }, items.activeWires)).toContain("Select wires");
  expect(items.snapshot()).toEqual(original);
  expect(items.insertJunction(bend, items.crossing(bend))).toBe("");
  expect(items.activeWires.map(w => routePoints(w, pinPoint(w.end)))).toEqual([[start, bend], [bend, end]]);
  const [node] = comparePython(items);
  expect(node.branch_ids).toEqual([]);
  expect(node.endpoint_ids).toHaveLength(3);
});

test("crossings stay separate until confirmed, trace splits on deletion and follows the endpoint", async ({ page }) => {
  await page.goto(app);
  await button(page, "2D layer").click();
  for (const [x, y] of [[-5, 0], [5, 0], [0, 5], [0, -5]]) await junction(page, x, y);
  await wire(page, -5, 0, 5, 0);
  await wire(page, 0, 5, 0, -5);
  await expect(summary(page)).toHaveText("2 nets · 0 branch points");
  await page.locator("#object-list").selectOption("J1");
  await page.keyboard.press("t");
  await expect(page.locator(".wire.traced")).toHaveCount(1);
  await expect(members(page)).toContainText("J2");
  await expect(members(page)).not.toContainText("J3");
  await junction(page, 0, 0);
  await expect(button(page, "Insert junction")).toBeDisabled();
  await button(page, "Cancel").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".junction")).toHaveCount(4);
  await expect(page.locator(".wire")).toHaveCount(2);
  await page.locator("#grid").press("j");
  await point(page, 0, 0);
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await button(page, "Insert junction").click();
  await expect(page.locator(".wire.traced")).toHaveCount(4);
  await expect(summary(page)).toHaveText("1 net · 1 branch point");
  await expect(page.locator(".junction.selected .branch")).toHaveCount(1);
  await expect(members(page)).toContainText("J5 · Branch");
  const ids = () => page.locator(".wire, .junction circle").evaluateAll(nodes =>
    nodes.map(node => node.getAttribute("data-id")).sort());
  const split = await ids();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".wire.traced")).toHaveCount(1);
  await expect(summary(page)).toHaveText("2 nets · 0 branch points");
  await expect(page.locator(".junction")).toHaveCount(4);
  await page.keyboard.press("Control+y");
  await expect(page.locator(".wire.traced")).toHaveCount(4);
  expect(await ids()).toEqual(split);
  await page.keyboard.press("3");
  await expect(page.locator(".ruler")).toHaveCount(0);
  await page.locator("#object-list").selectOption("W1");
  await page.keyboard.press("Delete");
  await button(page, "Delete").click();
  await expect(summary(page)).toHaveText("2 nets · 1 branch point");
  await expect(members(page)).toContainText("J1");
  await expect(members(page)).not.toContainText("J5");
  await page.locator("#object-list").selectOption("J1");
  await page.keyboard.press("Delete");
  await button(page, "Delete").click();
  await expect(members(page)).toBeHidden();
  await expect(page.locator(".traced")).toHaveCount(0);
});

test("terminal buttons trace only their own side of a device across hidden and planar layers", async ({ page }) => {
  await page.goto(app);
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Resistor", exact: true }).click();
  await page.locator("#component-value").fill("4.7k");
  await button(page, "Choose position").click();
  await point(page, 0, 0);
  await button(page, "Add layer").click();
  await page.locator("#place-via").click();
  await button(page, "Choose position").click();
  await point(page, 5, 0);
  await junction(page, 5, 5);
  await wire(page, 5, 0, 5, 5);
  await page.locator(".layer-row button[aria-current=false]").click();
  await wire(page, 2, 0, 5, 0);
  await page.locator("#object-list").selectOption("R1");
  await button(page, "Inspector").click();
  await button(page, "Circuit").click();
  await page.getByRole("menuitem", { name: "Trace net", exact: true }).click();
  await expect(page.locator("#net-pins button").first()).toBeFocused();
  await page.locator("#net-pins button").last().click();
  await expect(summary(page)).toHaveText("2 nets · 0 branch points");
  await expect(page.locator(".wire.traced")).toHaveCount(2);
  await expect(page.locator(".via.traced")).toHaveCount(1);
  await expect(page.locator(".component circle.traced")).toHaveAttribute("data-terminal", "2");
  await expect(members(page)).toContainText("L2 · J1");
  await button(page, "Hide Layer 2").click();
  await expect(page.locator(".wire.traced")).toHaveCount(1);
  await expect(members(page)).toContainText("L2 · J1");
  await button(page, "2D layer").click();
  await expect(page.locator(".ruler")).toHaveCount(42);
  await expect(page.locator(".landing.traced")).toHaveCount(1);
  await page.locator("#net-pins button").first().click();
  await expect(members(page)).toContainText("R1.1");
  await expect(members(page)).not.toContainText("J1");
  await expect(page.locator(".wire.traced")).toHaveCount(0);
  await button(page, "Clear trace").click();
  await expect(page.locator(".traced")).toHaveCount(0);
  await expect(button(page, "Run")).toBeDisabled();
});

test("choose only one crossing wire, move its junction and remove it without affecting the other wire", async ({ page }) => {
  await page.goto(app);
  for (const [x, y] of [[-5, 0], [5, 0], [0, 5], [0, -5]]) await junction(page, x, y);
  await wire(page, -5, 0, 5, 0);
  await wire(page, 0, 5, 0, -5);
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Junction", exact: true }).click();
  await point(page, 0, 0);
  await page.getByRole("checkbox", { name: /W1/ }).check();
  await button(page, "Insert junction").click();
  await expect(summary(page)).toHaveText("2 nets · 0 branch points");
  await page.keyboard.press("m");
  await point(page, -3, 2);
  await expect(page.locator("#object-details")).toContainText("X -3 Y 2");
  await expect(button(page, "Rotate")).toBeDisabled();
  await page.keyboard.press("Delete");
  await expect(page.locator("#object-warning")).toContainText("2 attached wires");
  await button(page, "Delete").click();
  await expect(page.locator(".wire")).toHaveCount(1);
  await expect(summary(page)).toHaveText("3 nets · 0 branch points");
  await page.locator("#object-list").selectOption("W2");
  await page.keyboard.press("t");
  await expect(members(page)).toContainText("J3");
  await expect(members(page)).toContainText("J4");
});

test("narrow touch placement, ground tracing and reset", async ({ browser }) => {
  const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 320, height: 720 } });
  await page.goto(app);
  await button(page, "2D layer").tap();
  await button(page, "Junction").tap();
  await page.locator("#grid").tap();
  await expect(page.locator(".junction.selected")).toHaveCount(1);
  for (const x of [-5, 5]) {
    await button(page, "Ground").tap();
    await button(page, "Place ground").tap();
    await button(page, "Choose position").tap();
    await point(page, x, 0);
  }
  await expect(summary(page)).toHaveText("2 nets · 0 branch points");
  await page.locator("#net-picker").selectOption({ label: "0 · Ground · L1 · GND1.0" });
  await expect(page.locator(".ground circle.traced")).toHaveCount(2);
  await expect(page.locator(".junction circle.traced")).toHaveCount(0);
  await expect(members(page)).toContainText("GND2.0");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.reload();
  await expect(page.locator("#connectivity")).toBeHidden();
  await expect(page.locator(".traced, .junction")).toHaveCount(0);
  await page.close();
});

test("middle via tap and shared pins are detected by identity regardless of record order", () => {
  const stack = new LayerStack();
  stack.add();
  stack.add();
  const items = new WorkspaceObjects(stack);
  const [low, mid, high] = stack.layers;
  stack.select(mid);
  const p = { x: -3, y: 0, z: mid.z };
  const tap = items.viaDraft([high, low, mid], p);
  expect(items.put(p, undefined, tap)).toBe("");
  const center = { x: 2, y: 0, z: mid.z };
  const r = createComponent({ type: "resistor", name: "R1", ohms: 1000 }, mid, center);
  expect(items.put(center, undefined, r)).toBe("");
  expect(items.insertJunction({ x: 0, y: 5, z: mid.z }, [])).toBe("");
  const [first, second, dot, pad] = items.pins;
  for (const [start, end] of [[first, dot], [pad, first]]) {
    expect(typeof items.connect({ start, xFirst: true, bends: [] }, end)).toBe("object");
  }
  const nodes = comparePython(items);
  const viaNet = nodes.find(n => n.via_ids.length)!;
  expect(viaNet.branch_ids).toEqual([tap.id, terminal(first).id].sort());
  expect(viaNet.endpoint_ids).not.toContain(terminal(second).id);
  const data = items.snapshot();
  data.wires.reverse();
  data.junctions.reverse();
  data.vias[0].junction_ids.reverse();
  expect(extractNodes(data)).toEqual(nodes);
});
