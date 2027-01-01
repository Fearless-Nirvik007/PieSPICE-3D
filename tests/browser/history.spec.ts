import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createComponent } from "../../editor/components";
import { EditHistory } from "../../editor/history";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";
import { routePoints, pinPoint, type Pin } from "../../editor/wires";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("undo and redo reproduce every revision and route through a layer deletion and wire split", () => {
  const stack = new LayerStack();
  const items = new WorkspaceObjects(stack);
  const history = new EditHistory(stack, items);
  const read = () => ({
    circuit: items.snapshot(),
    paths: items.visibleWires(stack.layers).map(w => routePoints(w, pinPoint(w.end))),
  });
  const states = [read()];
  function edit(label: string, apply: () => unknown) {
    history.edit(label, apply);
    expect(history.undoLabel).toBe(label);
    states.push(read());
  }
  const point = (x: number, y: number) => ({ x, y, z: stack.active.z });
  const wire = (start: Pin, end: Pin) => {
    const route = { start, bends: [{ point: point(0, 4), xFirst: false }], xFirst: true };
    expect(items.connect(route, end)).toMatchObject({ end });
  };
  const r = createComponent({ type: "resistor", name: "R1", ohms: 1000 }, stack.active, point(-5, 0));
  edit("resistor", () => items.put(point(-5, 0), undefined, r));
  edit("add", () => stack.add());
  edit("rename", () => stack.rename("Upper"));
  const via = items.viaDraft(stack.layers, point(5, 0));
  edit("via", () => items.put(point(5, 0), undefined, via));
  edit("ground", () => items.put(point(-5, 0), undefined,
    createComponent({ type: "ground", name: "GND1" }, stack.active, point(-5, 0))));
  edit("return", () => wire(items.pins[0], items.pins[1]));
  stack.select(stack.layers[0]);
  items.syncLayers();
  edit("supply", () => wire(items.pins[1], items.pins[2]));
  edit("split", () => items.insertJunction(point(0, 4), items.activeWires));
  const lower = via.via.contacts[0];
  edit("move", () => items.put(point(7, 1), lower));
  edit("delete", () => stack.removeActive());
  expect(items.snapshot().wires).toHaveLength(0);
  expect(items.snapshot().vias).toHaveLength(0);
  const restored = [read()];
  for (let i = states.length - 2; i >= 0; i--) {
    history.undo();
    restored.unshift(read());
    expect(restored[0]).toEqual(states[i]);
  }
  expect(history.undo()).toBeUndefined();
  for (const state of states.slice(1)) {
    history.redo();
    expect(read()).toEqual(state);
  }
  expect(history.redo()).toBeUndefined();
  const revisions = execFileSync("python", ["-c", [
    "import sys, json",
    "from core.circuit import Circuit",
    "for pair in json.load(sys.stdin):",
    "    a, b = [Circuit.from_json(json.dumps(s)) for s in pair]",
    "    print(a.revision == b.revision)",
  ].join("\n")], { input: JSON.stringify(states.map((s, i) => [s.circuit, restored[i].circuit])), encoding: "utf8" });
  expect(revisions.trim().split(/\s+/)).toEqual(states.map(() => "True"));
});

test("the session retains 100 edits, ignores failed changes and drops only the abandoned future", () => {
  const stack = new LayerStack();
  const history = new EditHistory(stack, new WorkspaceObjects(stack));
  for (let i = 1; i <= 102; i++) history.edit("rename", () => stack.rename("Test " + i));
  for (let i = 0; i < 100; i++) expect(history.undo()).toBe("rename");
  expect(history.undo()).toBeUndefined();
  expect(stack.active.name).toBe("Test 2");
  history.edit("invalid", () => stack.rename(" "));
  history.edit("same", () => stack.rename(" Test 2 "));
  expect(history.redo()).toBe("rename");
  expect(stack.active.name).toBe("Test 3");
  history.edit("replacement", () => stack.rename("New name"));
  expect(history.redo()).toBeUndefined();
  expect(history.undo()).toBe("replacement");
  expect(stack.active.name).toBe("Test 3");
});

test("toolbar, menus and shortcuts share history across projections, drafts and reload", async ({ page }) => {
  await page.goto(app);
  const undo = button(page, "Undo"), redo = button(page, "Redo");
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await button(page, "Marker").click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("r");
  await expect(undo).toHaveAttribute("title", /rotate M1/);
  await button(page, "2D layer").click();
  await button(page, "Zoom in").click();
  await button(page, "Edit").click();
  await page.getByRole("menuitem", { name: /^Undo/ }).click();
  await expect(page.locator("#object-details")).toHaveText("X 0 Y 0 Z 0 · 0°");
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator("#object-details")).toContainText("90°");
  await undo.click();
  await page.keyboard.press("m");
  await page.keyboard.press("Enter");
  await button(page, "Delete object").click();
  await button(page, "Cancel").click();
  await button(page, "Marker").click();
  await page.keyboard.press("Enter");
  await expect(page.locator("#grid-help")).toContainText("occupies");
  await expect(redo).toBeEnabled();
  await page.keyboard.press("Control+y");
  await expect(page.locator("#select-object")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".direction")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Shift+r");
  await expect(redo).toBeDisabled();
  await expect(page.locator("#object-details")).toContainText("270°");
  await page.keyboard.press("Meta+z");
  await expect(page.locator("#object-details")).toHaveText("X 0 Y 0 Z 0 · 0°");
  await page.keyboard.press("Meta+Shift+z");
  await expect(page.locator("#object-details")).toContainText("270°");
  await page.reload();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
});

test("layer identity survives rename and redo, with native text undo and no reused layer labels", async ({ page }) => {
  await page.goto(app);
  await button(page, "Add layer").click();
  await button(page, "Rename layer").click();
  const input = page.locator("#new-name");
  await input.pressSequentially("Top");
  await input.press("Control+z");
  await expect(input).toHaveValue("Layer 2");
  await expect(page.locator(".layer-row")).toHaveCount(2);
  await input.fill("Top");
  await input.press("Enter");
  await button(page, "Hide Top").click();
  await page.keyboard.press("Control+z");
  await expect(page.locator("#layer-name")).toHaveText("Layer 2");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".layer-row")).toHaveCount(1);
  await button(page, "Edit").click();
  await page.getByRole("menuitem", { name: /^Redo/ }).click();
  await button(page, "Redo").click();
  await expect(page.locator("#layer-name")).toHaveText("Top");
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  await button(page, "Add layer").click();
  await expect(page.locator("#layer-name")).toHaveText("Layer 3");
  await expect(button(page, "Redo")).toBeDisabled();
});

test("component name and resistance round-trip without replacing pins or recording a no-op", async ({ page }) => {
  await page.goto(app);
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Resistor", exact: true }).click();
  await page.locator("#component-value").fill("1k");
  await button(page, "Choose position").click();
  await page.keyboard.press("r");
  await page.keyboard.press("Enter");
  const ids = () => page.locator(".component, .component circle").evaluateAll(all => all.map(p => p.getAttribute("data-id")));
  const before = await ids();
  await page.keyboard.press("e");
  await page.locator("#component-name").fill("Rload");
  await page.locator("#component-value").fill("2k");
  await button(page, "Apply changes").click();
  await page.keyboard.press("Control+z");
  await expect(page.locator("#object-list")).toHaveValue("R1");
  await expect(page.locator(".resistor")).toContainText("1 kΩ");
  await page.keyboard.press("e");
  await button(page, "Apply changes").click();
  await button(page, "Redo").click();
  await expect(page.locator(".resistor")).toContainText("2 kΩ");
  await expect(page.locator("#object-list")).toHaveValue("Rload");
  await page.keyboard.press("Delete");
  await button(page, "Delete").click();
  await expect(page.locator(".resistor")).toHaveCount(0);
  await button(page, "Undo").click();
  expect(await ids()).toEqual(before);
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  await expect(page.locator(".resistor")).toHaveCount(0);
  await button(page, "Redo").click();
  await expect(page.locator("#object-details")).toContainText("90°");
  expect(await ids()).toEqual(before);
});
