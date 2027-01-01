import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";
import { createComponent } from "../../editor/components";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const layer = (page: Page, n: number) => page.getByRole("checkbox", { name: new RegExp("^L" + n + " ") });
const pads = (page: Page) => page.locator(".via .landing");

async function keys(page: Page, ...sequence: string[]) {
  for (const key of sequence) await page.keyboard.press(key);
}

async function stack(page: Page, count: number) {
  await page.goto(app);
  await expect(page.locator("#place-via")).toBeDisabled();
  for (let n = 1; n < count; n++) await button(page, "Add layer").click();
}

async function place(page: Page) {
  await page.locator("#place-via").click();
  await button(page, "Choose position").click();
  await keys(page, "Home", "Enter");
}

async function wireResistor(page: Page) {
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Resistor", exact: true }).click();
  await page.locator("#component-value").fill("10k");
  await button(page, "Choose position").click();
  await keys(page, "Home", "Shift+ArrowRight", "Enter", "l", "Home", "Enter",
    "ArrowRight", "ArrowRight", "ArrowRight", "Enter");
  await expect(page.locator(".wire.selected")).toHaveCount(1);
}

test("explicit contacts and local wires round-trip through Python without joining a skipped plane", () => {
  const layers = new LayerStack();
  const items = new WorkspaceObjects(layers);
  layers.add();
  layers.add();
  const [bottom, middle, top] = layers.layers;
  const p = { x: 1, y: 2, z: top.z };
  for (const invalid of [[top], [top, top], [top, { ...bottom }]]) {
    expect(items.put(p, undefined, items.viaDraft(invalid, p))).toContain("distinct");
  }
  const contact = items.viaDraft([top, bottom], p);
  expect(items.snapshot().vias).toEqual([]);
  expect(items.put(p, undefined, contact)).toBe("");
  const original = items.snapshot();
  expect(original.junctions.map(j => j.layer_id)).toEqual([bottom.uuid, top.uuid]);
  expect(original.vias).toEqual([{ id: contact.via.id, junction_ids: original.junctions.map(j => j.id) }]);
  for (const row of [top, middle, bottom]) {
    layers.select(row);
    items.syncLayers();
    const point = { x: row === middle ? 1 : 5, y: 2, z: row.z };
    const part = createComponent({ type: "resistor", name: "R" + row.id, ohms: 1000 }, row, point);
    expect(items.put(point, undefined, part)).toBe("");
    const pad = items.pins.find(pin => pin.part.type === "via");
    const pin = items.pins.find(pin => pin.part.type === "resistor")!;
    if (row === middle) expect(pad).toBeUndefined();
    else expect(items.connect({ start: pin, bends: [], xFirst: true }, pad!)).toMatchObject({ end: pad });
  }
  const bottomPad = contact.via.contacts[0];
  expect(items.editVia(bottomPad, [bottom, middle, top])).toContain("occupies");
  expect(items.put({ x: -3, y: 4, z: 0 }, bottomPad)).toBe("");
  expect(items.editVia(bottomPad, [bottom, middle, top])).toBe("");
  const added = items.snapshot().junctions[1].id;
  expect(items.editVia(bottomPad, [bottom, middle])).toContain("wires");
  expect(items.editVia(bottomPad, [bottom, top])).toBe("");
  layers.toggleIsolation();
  const data = items.snapshot();
  expect(data.vias).toEqual(original.vias);
  expect(data.junctions).toEqual(original.junctions.map(j => ({ ...j, x: -3, y: 4 })));
  expect(data.wires.map(w => w.end_id)).toEqual([contact.id, bottomPad.id]);
  expect(data.components).toHaveLength(3);
  expect(data.nets).toEqual([]);
  expect(JSON.stringify(data)).not.toContain(added);
  const result = execFileSync("python", ["-c", [
    "import sys",
    "from core.circuit import Circuit",
    "from core.library import validate_library",
    "model = Circuit.from_json(sys.stdin.read())",
    "validate_library(model)",
    "print(model.to_json())",
  ].join("\n")], { input: JSON.stringify(data), encoding: "utf8" });
  expect(JSON.parse(result)).toEqual(data);
  items.selected = bottomPad;
  items.remove();
  expect(items.snapshot()).toMatchObject({ vias: [], junctions: [], wires: [] });
  expect(items.snapshot().components).toHaveLength(3);
});

test("three-layer picking, cancellation, 2D visibility and editing preserve explicit contact IDs", async ({ page }) => {
  await stack(page, 3);
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Via", exact: true }).click();
  await expect(layer(page, 3)).toBeChecked();
  await expect(layer(page, 3)).toBeDisabled();
  await expect(button(page, "Choose position")).toBeDisabled();
  await layer(page, 1).check();
  await button(page, "Choose position").click();
  await expect(page.locator(".via.pending")).toHaveCount(1);
  await keys(page, "Escape");
  await expect(pads(page)).toHaveCount(0);
  await keys(page, "b");
  await layer(page, 1).check();
  await button(page, "Choose position").click();
  await keys(page, "Home", "Shift+ArrowLeft", "Enter");
  await expect(pads(page)).toHaveCount(2);
  const id = (await page.locator(".via").getAttribute("data-id"))!;
  const ids = await pads(page).evaluateAll(nodes => nodes.map(node => node.getAttribute("data-id")));
  await expect(button(page, "Rotate")).toBeDisabled();
  await keys(page, "2");
  await expect(pads(page)).toHaveCount(1);
  await expect(page.locator(".via text")).toContainText("L1 ↕ L3");
  await page.locator("#plan-layer").selectOption("2");
  await expect(pads(page)).toHaveCount(0);
  await expect(page.locator("#place-wire")).toBeDisabled();
  await page.locator("#plan-layer").selectOption("1");
  await expect(pads(page)).toHaveAttribute("data-id", ids[0]!);
  await page.locator("#object-list").selectOption("Via 1");
  await keys(page, "e");
  await layer(page, 2).check();
  await button(page, "Apply changes").click();
  await keys(page, "3");
  await expect(pads(page)).toHaveCount(3);
  const middle = page.locator('.landing[data-layer="2"]');
  const middleId = await middle.getAttribute("data-id");
  await button(page, "Undo").click();
  await expect(middle).toHaveCount(0);
  await button(page, "Redo").click();
  await expect(middle).toHaveAttribute("data-id", middleId!);
  await expect(page.locator(".via")).toHaveAttribute("data-id", id);
  await expect(page.locator('.landing[data-layer="3"]')).toHaveAttribute("data-id", ids[1]!);
  await button(page, "Isolate").click();
  await expect(pads(page)).toHaveCount(1);
  await expect(page.locator("#object-note")).toContainText("Layer 3");
  await button(page, "Restore").click();
  await expect(pads(page)).toHaveCount(3);
});

test("a blocked or overlapping via never creates a partial connection", async ({ page }) => {
  await page.goto(app);
  await button(page, "Marker").click();
  await keys(page, "Home", "Enter");
  await button(page, "Add layer").click();
  await button(page, "Hide Layer 1").click();
  await place(page);
  await expect(page.locator("#grid-help")).toContainText("occupies this point on L1");
  await expect(page.locator(".via.invalid")).toHaveCount(1);
  await keys(page, "Shift+ArrowUp", "Enter");
  await expect(page.locator(".via.selected")).toHaveCount(1);
  await page.locator("#explorer-via").click();
  await expect(layer(page, 1)).toHaveAccessibleName(/Hidden/);
  await button(page, "Choose position").click();
  await keys(page, "Enter");
  await expect(page.locator("#grid-help")).toContainText("overlaps Via 1");
  await keys(page, "Escape");
  await button(page, "Show all layers").click();
  await expect(pads(page)).toHaveCount(2);
  await page.locator("#object-list").selectOption("Via 1");
  await keys(page, "m", "Home", "Enter");
  await expect(page.locator("#object-details")).toContainText("Y 5");
  await keys(page, "Escape");
  await expect(page.locator(".via")).toHaveCount(1);
});

test("moving a via keeps wires on both planes aligned and deletion warns about remote wires", async ({ page }) => {
  await stack(page, 2);
  await place(page);
  await wireResistor(page);
  await page.locator(".layer-row button[aria-current=false]").click();
  await wireResistor(page);
  await page.locator("#object-list").selectOption("Via 1");
  const before = await page.locator(".wire").evaluateAll(nodes => nodes.map(n => n.getAttribute("data-id")));
  await keys(page, "m", "Home", "Shift+ArrowUp", "Enter");
  await expect(page.locator("#object-details")).toContainText("Y 5");
  await expect(page.locator(".landing.wired")).toHaveCount(2);
  expect(await page.locator("#projection").evaluate(svg =>
    [...svg.querySelectorAll<SVGGElement>(".wire")].map(w => {
      const pad = svg.querySelector<SVGCircleElement>('circle[data-id="' + w.dataset.start + '"]')!;
      const first = w.querySelector("polyline")!.points[0];
      return Math.hypot(first.x - pad.cx.baseVal.value, first.y - pad.cy.baseVal.value);
    }))).toEqual([0, 0]);
  await keys(page, "Delete");
  await expect(page.locator("#object-warning")).toContainText("2 attached wires");
  await button(page, "Cancel").click();
  expect(await page.locator(".wire").evaluateAll(nodes => nodes.map(n => n.getAttribute("data-id")))).toEqual(before);
  await button(page, "Delete layer").click();
  await expect(page.locator("#delete-warning")).toContainText("Via 1 on all layers");
  await expect(page.locator("#delete-warning")).toContainText("1 attached wire on other layers");
  await button(page, "Delete").click();
  await expect(page.locator(".via, .wire, .wired")).toHaveCount(0);
  await expect(page.locator(".resistor")).toHaveCount(1);
  await expect(page.locator("#place-via")).toBeDisabled();
  await button(page, "Undo").click();
  await expect(page.locator(".landing.wired")).toHaveCount(2);
  await expect(page.locator(".resistor")).toHaveCount(2);
  expect(await page.locator(".wire").evaluateAll(nodes => nodes.map(n => n.getAttribute("data-id")))).toEqual(before);
  await expect(page.locator("#object-details")).toContainText("Y 5");
  await button(page, "Undo").click();
  await expect(page.locator("#object-details")).toContainText("Y 0");
  await button(page, "Redo").click();
  await button(page, "Redo").click();
  await expect(page.locator(".via, .wire, .wired")).toHaveCount(0);
});

test("deleting one of three contacts retains the other two and their wires", async ({ page }) => {
  await stack(page, 3);
  await page.locator("#place-via").click();
  await layer(page, 1).check();
  await layer(page, 2).check();
  await button(page, "Choose position").click();
  await keys(page, "Home", "Enter");
  await wireResistor(page);
  await page.locator("#plan-view").click();
  await page.locator("#plan-layer").selectOption("2");
  await page.locator("#object-list").selectOption("Via 1");
  await button(page, "Edit via").click();
  await layer(page, 3).uncheck();
  await button(page, "Apply changes").click();
  await expect(page.locator("#via-error")).toContainText("Remove the wires");
  await button(page, "Cancel").click();
  await button(page, "Delete layer").click();
  await expect(page.locator("#delete-warning")).toContainText("1 via contact");
  await button(page, "Delete").click();
  await button(page, "3D stack").click();
  await expect(pads(page)).toHaveCount(2);
  await expect(page.locator(".via text")).toContainText("L1 ↕ L3");
  await expect(page.locator(".wire")).toHaveCount(1);
  await page.locator("#object-list").selectOption("Via 1");
  await keys(page, "Delete");
  await button(page, "Delete").click();
  await expect(page.locator(".wire, .via")).toHaveCount(0);
  await expect(page.locator(".resistor")).toHaveCount(1);
  await button(page, "Undo").click();
  await expect(pads(page)).toHaveCount(2);
  await button(page, "Undo").click();
  await expect(pads(page)).toHaveCount(3);
  await expect(page.locator(".wire")).toHaveCount(1);
});

test("touch placement and selection fit a narrow viewport", async ({ browser }) => {
  const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 320, height: 720 } });
  await stack(page, 2);
  await button(page, "2D layer").tap();
  await page.locator("#place-via").tap();
  const dialog = page.locator("#via-dialog");
  expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
  await button(page, "Choose position").tap();
  const grid = page.locator("#grid");
  await grid.tap();
  await expect(page.locator(".via.selected")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await grid.tap();
  await expect(page.locator("#object-list")).toHaveValue("Via 1");
  await button(page, "3D stack").tap();
  await expect(pads(page)).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await button(page, "Undo").tap();
  await expect(pads(page)).toHaveCount(0);
  await button(page, "Redo").tap();
  await expect(pads(page)).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".via")).toHaveCount(0);
  await page.close();
});

test("the shaft selects the via only on contacted layers and drag moves all pads", async ({ page }) => {
  await stack(page, 3);
  await page.locator("#place-via").click();
  await layer(page, 1).check();
  await button(page, "Choose position").click();
  await keys(page, "Home", "Enter", "Escape");
  const center = () => page.locator("#projection").evaluate(svg => {
    const line = svg.querySelector(".via path")!.getBoundingClientRect();
    return { x: line.x + line.width / 2, y: line.y + line.height / 2 };
  });
  const pos = await center();
  await page.mouse.click(pos.x, pos.y);
  await expect(page.locator("#object-list")).toHaveValue("Via 1");
  const pad = page.locator(".via .active");
  const [x, y, dx, dy] = await page.locator("#projection").evaluate(svg => {
    const p = svg.querySelector(".via .active")!.getBoundingClientRect();
    const [a, b] = Array.from(svg.querySelector<SVGPolygonElement>(".plane")!.points);
    return [p.x + p.width / 2, p.y + p.height / 2, (b.x - a.x) / 5, (b.y - a.y) / 5];
  });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("#object-details")).toContainText("X 4 Y 0");
  await expect(pad).toHaveCount(1);
  await page.locator(".layer-row").filter({ hasText: "Layer 2" }).locator("button").first().click();
  await expect(pad).toHaveCount(0);
  const skipped = await center();
  await page.mouse.click(skipped.x, skipped.y);
  await expect(page.locator("#object-list")).toHaveValue("");
  await expect(page.locator(".via.context")).toHaveCount(1);
  await expect(page.locator("#place-wire")).toBeDisabled();
});
