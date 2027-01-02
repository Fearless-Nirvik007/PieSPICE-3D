import { expect, test, type Page } from "@playwright/test";
import { parsePassive } from "../../editor/components";
import { pathToFileURL } from "node:url";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search parts" });

test("offline library displays pin order, symbols, equations and required SI inputs", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await page.goto(app);
  for (const [name, prefix, pins, equation, input] of [
    ["Resistor", "R", ["1", "2"], "V₁ − V₂ = I · R", "Resistance (Ω), greater than 0"],
    ["Capacitor", "C", ["1", "2"], "I = C · d(V₁ − V₂)/dt", "Capacitance (F), greater than 0"],
    ["Inductor", "L", ["1", "2"], "V₁ − V₂ = L · dI/dt", "Inductance (H), greater than 0"],
    ["Voltage source", "V", ["+", "-"], "V(+) − V(−) = Vdc", "DC voltage (V), any finite value"],
    ["Ground", "GND", ["0"], "V(0) = 0 V", "None"],
  ] as const) {
    const entry = button(page, name);
    await entry.click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("#part-pins text")).toHaveText([...pins]);
    await expect(dialog.locator("#part-symbol")).toBeVisible();
    await expect(dialog.locator("#part-order")).toHaveText(pins.join(" → "));
    await expect(dialog.locator("#part-prefix")).toHaveText(prefix);
    await expect(dialog.locator("#part-input")).toHaveText(input);
    await expect(dialog.locator("#part-equation")).toHaveText(equation);
    await expect(button(page, "Place " + name.toLowerCase())).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(entry).toBeFocused();
  }
  expect(requests).toEqual([app]);
});

test("menu restores the explorer and keyboard search handles units and no matches", async ({ page }) => {
  await page.goto(app);
  await button(page, "Explorer").click();
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Component library" }).click();
  const field = search(page);
  await expect(field).toBeFocused();
  for (const [term, part] of [
    ["oHm", "Resistor"], ["Ω", "Resistor"], ["r", "Resistor"],
    ["dc voltage", "Voltage source"], ["V", "Voltage source"], ["GND", "Ground"],
    ["C", "Capacitor"], ["inductance", "Inductor"], ["independent", "Voltage source"], ["references", "Ground"],
  ]) {
    await field.fill(term);
    await expect(page.locator("#part-list button:visible")).toHaveCount(1);
    await expect(button(page, part)).toBeVisible();
  }
  await field.press("Enter");
  await expect(page.getByRole("dialog", { name: "Ground" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await field.fill("unknown");
  await expect(page.locator("#part-status")).toHaveText("No matching parts");
  await field.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await field.press("Escape");
  await expect(page.locator("#part-list button:visible")).toHaveCount(5);
  await field.fill("passive");
  await expect(page.locator("#part-list button:visible")).toHaveCount(3);
});

test("browsing leaves the active layer, marker, results and placement controls unchanged", async ({ page }) => {
  await page.goto(app);
  await button(page, "Add layer").click();
  await button(page, "2D layer").click();
  await button(page, "Marker").click();
  await page.keyboard.press("Enter");
  await button(page, "Resistor").click();
  await button(page, "Close component details").click();
  await expect(page.locator("#plan-layer")).toHaveValue("2");
  await expect(page.locator(".direction.selected")).toHaveText("M1");
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
  await expect(button(page, "Run")).toBeDisabled();
  await button(page, "Place").click();
  for (const name of ["Resistor", "Capacitor", "Inductor", "Voltage source", "Ground"]) {
    await expect(page.getByRole("menuitem", { name, exact: true })).toBeEnabled();
  }
  await expect(page.getByRole("menuitem", { name: "Wire", exact: true })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: "Via", exact: true })).toBeEnabled();
});

test("component details fit narrow touch screens", async ({ browser }) => {
  const page = await browser.newPage({ offline: true, hasTouch: true, viewport: { width: 320, height: 680 } });
  await page.goto(app);
  await button(page, "Voltage source").tap();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await button(page, "Close component details").tap();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.close();
});

test("capacitance and inductance distinguish SI units, multipliers and invalid input", () => {
  for (const [type, unit, wrong] of [["capacitor", "F", "H"], ["inductor", "H", "F"]] as const) {
    for (const [text, si] of [["1", 1], ["1" + unit, 1], ["3.3 µ" + unit, 3.3e-6], ["1u", 1e-6],
      ["5e-2 n" + unit, 5e-11], ["2m" + unit, 0.002], ["1M" + unit, 1e6], ["1f" + unit, 1e-15],
      ["4.7p", 4.7e-12], ["1μ", 1e-6]] as const) {
      expect(parsePassive(type, text)).toBe(si);
    }
    for (const invalid of ["1" + wrong, "1m" + wrong, "1M", "1f", "", "0", "-1", "1e-999", "1e999", "1e16", "1V"]) {
      expect(typeof parsePassive(type, invalid)).toBe("string");
    }
  }
});
