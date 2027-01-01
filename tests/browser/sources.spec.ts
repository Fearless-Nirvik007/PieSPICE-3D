import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";
import { createComponent, parseVoltage } from "../../editor/components";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const source = (page: Page) => page.locator(".source.selected");
const ground = (page: Page) => page.locator(".ground.selected");
const dc = (page: Page) => page.getByRole("textbox", { name: "DC voltage" });
const reference = (page: Page) => page.getByRole("textbox", { name: "Reference", exact: true });

async function start(page: Page, name: "Voltage source" | "Ground") {
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function position(page: Page, ...keys: string[]) {
  await button(page, "Choose position").click();
  for (const key of ["Home", ...keys, "Enter"]) await page.keyboard.press(key);
}

async function terminals(page: Page) {
  return page.locator(".component.selected").evaluate(group => ({
    id: group.getAttribute("data-id"),
    pins: [...group.querySelectorAll("circle")].map(pin => [pin.dataset.terminal, pin.dataset.id]),
  }));
}

test("signed voltage conversion distinguishes zero, milli, mega and underflow", () => {
  const cases: [string, number][] = [
    ["0", 0], ["-0.0 V", 0], ["+5V", 5], ["-1.2 V", -1.2], ["−200 mV", -0.2],
    ["0.5kV", 500], ["1e-3 V", 0.001], ["5µV", 5e-6], ["2MV", 2e6], ["1.5Meg", 1.5e6],
  ];
  for (const [input, expected] of cases) expect(parseVoltage(input)).toBe(expected);
  for (const bad of ["", "NaN", "Infinity", "2M", "200 mA", "1Ω", "1 2", "1e999", "-1e-999", "1e16"]) {
    expect(typeof parseVoltage(bad)).toBe("string");
  }
});

test("multilayer mixed snapshots retain signed volts and distinct reference pins in Python", () => {
  const stack = new LayerStack();
  const items = new WorkspaceObjects(stack);
  const a = { x: 1, y: 3, z: 0 };
  const b = { x: 1, y: -3, z: 0 };
  const v = createComponent({ type: "source", name: "V1", volts: -0.2 }, stack.active, a, 270);
  const g = createComponent({ type: "ground", name: "GND1" }, stack.active, b);
  expect(items.put(a, undefined, v)).toBe("");
  expect(items.put(b, undefined, g)).toBe("");
  stack.add();
  items.syncLayers();
  const r = createComponent({ type: "resistor", name: "R1", ohms: 10_000 }, stack.active, a);
  const g2 = createComponent({ type: "ground", name: "GND2" }, stack.active, b);
  expect(items.put({ ...a, z: 5 }, undefined, r)).toBe("");
  expect(items.put({ ...b, z: 5 }, undefined, g2)).toBe("");
  stack.toggleIsolation();
  const data = items.snapshot();
  expect(data.components[0].parameters).toEqual([{ name: "dc", value_si: -0.2, unit: "V" }]);
  expect(data.components[0].terminals.map(pin => pin.name)).toEqual(["+", "-"]);
  expect(data.components[1].terminals.map(pin => pin.name)).toEqual(["0"]);
  expect(data.components[1].parameters).toEqual([]);
  expect(data.components[1].terminals[0].id).not.toBe(data.components[3].terminals[0].id);
  expect(data).toMatchObject({ wires: [], vias: [], nets: [], junctions: [] });
  const result = execFileSync("python", ["-c", [
    "import sys",
    "from core.circuit import Circuit",
    "from core.library import validate_library",
    "model = Circuit.from_json(sys.stdin.read())",
    "validate_library(model)",
    "print(model.to_json())",
  ].join("\n")], { input: JSON.stringify(data), encoding: "utf8" });
  expect(JSON.parse(result)).toEqual(data);
});

test("polarity follows the correct terminal through quarter turns, camera changes and edits", async ({ page }) => {
  await page.goto(app);
  await button(page, "Voltage source").click();
  await button(page, "Place voltage source").click();
  await expect(reference(page)).toHaveValue("V1");
  await expect(dc(page)).toHaveValue("");
  await dc(page).fill("-200 mV");
  await expect(page.locator("#si-value")).toHaveText("-0.2 V");
  await position(page, "Shift+ArrowLeft");
  const original = await terminals(page);
  expect(original.pins.map(pin => pin[0])).toEqual(["+", "-"]);
  await expect(source(page).locator(".value")).toHaveText("V1 · -0.2 V");
  await button(page, "2D layer").click();
  await expect(page.locator(".ruler")).toHaveCount(42);
  for (const [dx, dy] of [[-1, 0], [0, 1], [1, 0], [0, -1]]) {
    const pin = source(page).locator("circle").first();
    for (const [axis, direction] of [["x", dx], ["y", dy]] as const) {
      const coord = Number(await pin.getAttribute("c" + axis));
      expect(Math.sign(Math.round(coord)) + 0).toBe(direction);
      const sign = source(page).locator(".polarity").first();
      await expect(sign).toHaveText("+");
      expect(Math.sign(Math.round(Number(await sign.getAttribute(axis)))) + 0).toBe(direction);
    }
    expect(await terminals(page)).toEqual(original);
    await button(page, "Rotate").click();
  }
  await button(page, "3D stack").click();
  await page.locator("#camera-view").selectOption("Bottom");
  await expect(page.locator("#angles")).toContainText("-90.0");
  await button(page, "Edit voltage source").click();
  await dc(page).fill("0");
  await reference(page).fill("Vread");
  await button(page, "Apply changes").click();
  await expect(source(page).locator(".value")).toHaveText("Vread · 0 V");
  await page.keyboard.press("m");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.locator("#object-details")).toHaveText("X -5 Y 1 Z 0 · 0°");
  expect(await terminals(page)).toEqual(original);
  await expect(button(page, "Run")).toBeDisabled();
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
});

test("ground has one stable pin at the anchor and never accepts a stale voltage", async ({ page }) => {
  await page.goto(app);
  await start(page, "Voltage source");
  await dc(page).fill("1.25");
  await position(page);
  await start(page, "Ground");
  await expect(reference(page)).toHaveValue("GND1");
  await expect(page.locator("#component-value")).toBeHidden();
  await position(page, "Shift+ArrowDown");
  const original = await terminals(page);
  expect(original.pins.map(pin => pin[0])).toEqual(["0"]);
  await expect(ground(page).locator("circle")).toHaveAttribute("cx", "0");
  const path = ground(page).locator("path").first();
  const before = await path.getAttribute("transform");
  await page.keyboard.press("r");
  await expect(path).not.toHaveAttribute("transform", before!);
  await page.keyboard.press("e");
  await reference(page).fill("GNDreturn");
  await button(page, "Apply changes").click();
  await expect(ground(page).locator(".value")).toHaveText("GNDreturn");
  expect(await terminals(page)).toEqual(original);
  await page.keyboard.press("Delete");
  await button(page, "Cancel").click();
  expect(await terminals(page)).toEqual(original);
  await button(page, "Delete object").click();
  await button(page, "Delete").click();
  await expect(page.locator(".ground")).toHaveCount(0);
  await expect(page.locator(".source")).toHaveCount(1);
});

test("bad inputs, edge placement and cross-layer name collisions leave existing parts intact", async ({ page }) => {
  await page.goto(app);
  await start(page, "Voltage source");
  for (const bad of ["", "1e-999", "2M", "470 ohm"]) {
    await dc(page).fill(bad);
    await button(page, "Choose position").click();
    await expect(page.locator("#component-error")).not.toBeEmpty();
  }
  await dc(page).fill("3.3");
  await position(page, "Shift+ArrowRight", "Shift+ArrowRight");
  await expect(page.locator(".source.invalid")).toHaveCount(1);
  await page.keyboard.press("r");
  await page.keyboard.press("Enter");
  await expect(source(page).locator(".value")).toHaveText("V1 · 3.3 V");
  await page.keyboard.press("e");
  await dc(page).fill("-5");
  await page.keyboard.press("Escape");
  await expect(source(page).locator(".value")).toHaveText("V1 · 3.3 V");
  await button(page, "Add layer").click();
  await start(page, "Voltage source");
  await expect(reference(page)).toHaveValue("V2");
  await reference(page).fill("v1");
  await dc(page).fill("5");
  await button(page, "Choose position").click();
  await expect(page.locator("#component-error")).toContainText("already in use");
  await button(page, "Cancel").click();
  await start(page, "Ground");
  await position(page, "Shift+ArrowRight", "Shift+ArrowRight");
  await expect(page.locator(".source.context")).toHaveCount(1);
  await button(page, "Delete layer").click();
  await expect(page.getByRole("dialog")).toContainText("1 ground reference");
  await button(page, "Delete").click();
  await expect(page.locator(".source .value")).toHaveText("V1 · 3.3 V");
  await expect(page.locator(".ground")).toHaveCount(0);
});

test("source and ground can be placed by touch at 320 pixels", async ({ browser }) => {
  const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 320, height: 740 } });
  await page.goto(app);
  await button(page, "2D layer").tap();
  for (const name of ["Voltage source", "Ground"]) {
    await button(page, name).tap();
    await button(page, "Place " + name.toLowerCase()).tap();
    if (name === "Voltage source") await dc(page).fill("1.2 V");
    await button(page, "Choose position").tap();
    const grid = page.locator("#grid");
    const box = (await grid.boundingBox())!;
    await grid.tap({ position: { x: box.width / 2, y: box.height / 2 + (name === "Ground" ? 40 : -40) } });
  }
  await expect(page.locator(".source .value")).toHaveText("V1 · 1.2 V");
  await expect(ground(page).locator(".value")).toHaveText("GND1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.close();
});
