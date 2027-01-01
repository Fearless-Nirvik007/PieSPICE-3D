import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";
import { createComponent, parseResistance, resistanceLabel } from "../../editor/components";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const selected = (page: Page) => page.locator(".resistor.selected");

async function start(page: Page, value: string) {
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Resistor", exact: true }).click();
  await page.locator("#component-value").fill(value);
  await button(page, "Choose position").click();
}

async function point(page: Page, x: number, y: number) {
  return page.locator(".plane").evaluate((plane, [x, y]) => {
    const rect = plane.closest("svg")!.getBoundingClientRect();
    const [a, b, , d] = Array.from((plane as SVGPolygonElement).points);
    return {
      x: rect.left + a.x + ((x + 10) * (b.x - a.x) + (y + 10) * (d.x - a.x)) / 20,
      y: rect.top + a.y + ((x + 10) * (b.y - a.y) + (y + 10) * (d.y - a.y)) / 20,
    };
  }, [x, y]);
}

async function identities(page: Page) {
  return selected(page).evaluate(group =>
    [group, ...group.querySelectorAll("circle")].map(node => node.getAttribute("data-id")));
}

test("resistance multipliers are unambiguous and labels preserve SI values", () => {
  const cases: [string, number][] = [
    ["470", 470], ["4.7k", 4700], [" 2 KΩ ", 2000], ["3.3Meg", 3_300_000], ["1MΩ", 1e6],
    ["2mΩ", 0.002], ["1e-3", 0.001], ["1.8 Gohm", 1.8e9], [".1Ω", 0.1], ["2µ", 2e-6],
    ["1e-15", 1e-15], ["5e-324", 5e-324], ["10000.123456789", 10000.123456789],
  ];
  for (const [input, ohms] of cases) {
    expect(parseResistance(input)).toBe(ohms);
    expect(parseResistance(resistanceLabel(ohms))).toBe(ohms);
  }
  for (const bad of ["", "0", "-1", "10M", "1e-999", "1e999", "1V", "10kfoo", "1e16", "1,000", "NaN"]) {
    expect(typeof parseResistance(bad)).toBe("string");
  }
});

test("editor snapshots round-trip through the actual Python circuit model and library", () => {
  const layers = new LayerStack();
  const objects = new WorkspaceObjects(layers);
  const first = { x: 1, y: -3, z: 0 };
  const part = createComponent({ type: "resistor", name: "R1", ohms: 4700 }, layers.active, first, 90);
  expect(objects.put(first, undefined, part)).toBe("");
  const before = objects.snapshot();
  expect(objects.put({ ...first, x: 4 }, objects.selected)).toBe("");
  layers.rename("Base");
  layers.add();
  objects.syncLayers();
  const second = { ...first, z: 5 };
  expect(objects.put(second)).toBe("");
  const other = createComponent({ type: "resistor", name: "R2", ohms: 0.002 }, layers.active, second, 0);
  expect(objects.put({ ...second, x: -3 }, undefined, other)).toBe("");
  layers.toggleIsolation();
  const after = objects.snapshot();
  expect(before.components[0].x).toBe(1);
  expect(after.components[0].x).toBe(4);
  expect(before.id).toBe(after.id);
  expect(after.components).toHaveLength(2);
  expect(after.components[0].terminals).toEqual(before.components[0].terminals);
  const result = execFileSync("python", ["-c", [
    "import sys",
    "from core.circuit import Circuit",
    "from core.library import validate_library",
    "model = Circuit.from_json(sys.stdin.read())",
    "validate_library(model)",
    "print(model.to_json())",
  ].join("\n")], { input: JSON.stringify(after), encoding: "utf8" });
  expect(JSON.parse(result)).toEqual(after);
});

test("library placement, drag, rotation and edits preserve the component and both pin IDs", async ({ page }) => {
  await page.goto(app);
  await button(page, "Resistor").click();
  await button(page, "Place resistor").click();
  await expect(page.locator("#component-name")).toHaveValue("R1");
  await expect(page.locator("#component-value")).toHaveValue("");
  await page.locator("#component-value").fill("4.7k");
  await expect(page.locator("#si-value")).toHaveText("4700 Ω");
  await button(page, "Choose position").click();
  const a = await point(page, -4, 3);
  await page.mouse.move(a.x, a.y);
  await expect(page.locator(".resistor.pending .value")).toHaveText("R1 · 4.7 kΩ");
  await page.mouse.click(a.x, a.y);
  const original = await identities(page);
  expect(new Set(original).size).toBe(3);
  await expect(page.locator("#object-details")).toHaveText("X -4 Y 3 Z 0 · 0°");
  const end = await point(page, 5, -3);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("#object-details")).toHaveText("X 5 Y -3 Z 0 · 0°");
  await button(page, "2D layer").click();
  await expect(page.locator(".ruler")).toHaveCount(42);
  await button(page, "Rotate").click();
  const pins = selected(page).locator("circle");
  expect(Number(await pins.first().getAttribute("cy"))).toBeGreaterThan(0);
  expect(Number(await pins.last().getAttribute("cy"))).toBeLessThan(0);
  await button(page, "Edit resistor").click();
  await page.locator("#component-name").fill("Rload");
  await page.locator("#component-value").fill("2Meg");
  await button(page, "Apply changes").click();
  await button(page, "3D stack").click();
  await expect(page.locator(".ruler")).toHaveCount(0);
  await expect(selected(page).locator(".value")).toHaveText("Rload · 2 MΩ");
  expect(await identities(page)).toEqual(original);
  await expect(page.locator("#object-details")).toHaveText("X 5 Y -3 Z 0 · 90°");
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
  await expect(button(page, "Run")).toBeDisabled();
});

test("invalid and canceled edits preserve the prior reference and resistance", async ({ page }) => {
  await page.goto(app);
  await start(page, "10k");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  const original = await identities(page);
  await page.keyboard.press("e");
  await page.locator("#component-name").fill("R3");
  for (const value of ["", "0", "-2", "2M", "3mV", "1e-900"]) {
    await page.locator("#component-value").fill(value);
    await button(page, "Apply changes").click();
    await expect(page.locator("#component-error")).not.toBeEmpty();
    await expect(selected(page).locator(".value")).toHaveText("R1 · 10 kΩ");
  }
  await button(page, "Cancel").click();
  expect(await identities(page)).toEqual(original);
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toContainText("Delete resistor?");
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(1);
  await button(page, "Delete object").click();
  await button(page, "Delete").click();
  await expect(page.locator(".resistor")).toHaveCount(0);
  await start(page, "1");
  await page.keyboard.press("Escape");
  await expect(page.locator(".resistor")).toHaveCount(0);
});

test("a narrow touch workspace allows preview rotation, placement and value editing", async ({ browser }) => {
  const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 320, height: 740 } });
  await page.goto(app);
  await button(page, "2D layer").tap();
  await button(page, "Resistor").tap();
  await button(page, "Place resistor").tap();
  await page.locator("#component-value").fill("33k");
  await button(page, "Choose position").tap();
  await button(page, "Rotate").tap();
  const p = await point(page, 2, -2);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator("#object-details")).toHaveText("X 2 Y -2 Z 0 · 90°");
  await button(page, "Edit resistor").tap();
  await page.locator("#component-value").fill("120");
  await button(page, "Apply changes").tap();
  await expect(selected(page).locator(".value")).toHaveText("R1 · 120 Ω");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.close();
});

test("keyboard placement and rotation respect grid bounds and occupied centers", async ({ page }) => {
  await page.goto(app);
  await start(page, "1k");
  for (const key of ["Home", "Shift+ArrowRight", "Shift+ArrowRight", "Enter"]) await page.keyboard.press(key);
  await expect(page.locator("#grid-help")).toContainText("Both resistor terminals");
  await expect(page.locator(".resistor.invalid")).toHaveCount(1);
  await page.keyboard.press("r");
  await page.keyboard.press("Enter");
  await expect(page.locator("#object-details")).toHaveText("X 10 Y 0 Z 0 · 90°");
  await page.keyboard.press("r");
  await expect(page.locator("#grid-help")).toContainText("Both resistor terminals");
  await expect(page.locator("#object-details")).toHaveText("X 10 Y 0 Z 0 · 90°");
  await page.keyboard.press("m");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.locator("#object-details")).toHaveText("X 0 Y 0 Z 0 · 90°");
  await start(page, "200");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.locator("#grid-help")).toContainText("R1 occupies");
  await page.keyboard.press("Escape");
  await expect(page.locator(".resistor")).toHaveCount(1);
});

test("references are unique across layers and confirmed layer removal preserves other parts", async ({ page }) => {
  await page.goto(app);
  await start(page, "1m");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  const original = await identities(page);
  await button(page, "Add layer").click();
  await start(page, "1k");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.locator(".resistor.context .value")).toHaveText("R1 · 1 mΩ");
  await expect(selected(page).locator(".value")).toHaveText("R2 · 1 kΩ");
  await page.keyboard.press("e");
  await page.locator("#component-name").fill("r1");
  await button(page, "Apply changes").click();
  await expect(page.locator("#component-error")).toContainText("already in use");
  await button(page, "Cancel").click();
  await button(page, "Delete layer").click();
  await expect(page.getByRole("dialog")).toContainText("and 1 resistor");
  await button(page, "Delete").click();
  await page.locator("#object-list").selectOption("R1");
  expect(await identities(page)).toEqual(original);
  await page.reload();
  await expect(page.locator(".resistor")).toHaveCount(0);
});
