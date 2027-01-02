import { expect, test, type Page } from "@playwright/test";
import { parsePassive, parseSourceValue } from "../../editor/components";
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
    ["Current source", "I", ["+", "-"], "I = Idc", "DC current (A), any finite value"],
    ["VCVS", "E", ["+", "-", "C+", "C-"], "Vout = A · Vctrl", "Voltage gain (unitless), any finite value"],
    ["VCCS", "G", ["+", "-", "C+", "C-"], "Iout = gm · Vctrl", "Transconductance (S), any finite value"],
    ["CCCS", "F", ["+", "-"], "Iout = β · Ictrl", "Current gain (unitless), any finite value"],
    ["CCVS", "H", ["+", "-"], "Vout = Rm · Ictrl", "Transresistance (Ω), any finite value"],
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
    await expect(button(page, "Place " + (name === name.toUpperCase() ? name : name.toLowerCase()))).toBeVisible();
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
    ["r", "Resistor"],
    ["dc voltage", "Voltage source"], ["V", "Voltage source"], ["GND", "Ground"],
    ["C", "Capacitor"], ["inductance", "Inductor"], ["I", "Current source"], ["references", "Ground"],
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
  await expect(page.locator("#part-list button:visible")).toHaveCount(15);
  for (const term of ["Q", "M", "BJT", "MOSFET"]) {
    await field.fill(term);
    await expect(page.locator("#part-list button:visible")).toHaveCount(2);
  }
  await field.fill("semiconductors");
  await expect(page.locator("#part-list button:visible")).toHaveCount(5);
  for (const query of ["oHm", "Ω"]) {
    await field.fill(query);
    await expect(page.locator("#part-list button:visible")).toHaveCount(2);
    await expect(button(page, "Resistor")).toBeVisible();
    await expect(button(page, "CCVS")).toBeVisible();
  }
  await field.fill("independent");
  await expect(page.locator("#part-list button:visible")).toHaveCount(2);
  await field.fill("controlled");
  await expect(page.locator("#part-list button:visible")).toHaveCount(4);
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

test("source coefficients allow signed gains and check their dimensions", () => {
  expect(parseSourceValue("current", "−2.5 mA")).toBe(-0.0025);
  expect(parseSourceValue("vccs", "2uS")).toBe(2e-6);
  expect(parseSourceValue("ccvs", "-3.3 kΩ")).toBe(-3300);
  expect(parseSourceValue("vcvs", "0")).toBe(0);
  expect(parseSourceValue("cccs", "+1.2e2")).toBe(120);
  for (const type of ["current", "vccs", "vcvs", "cccs", "ccvs"] as const) {
    for (const invalid of ["1e-999", "-1e999", "1V", "10M", "NaN", ""]) {
      expect(typeof parseSourceValue(type, invalid)).toBe("string");
    }
  }
  expect(typeof parseSourceValue("current", "1S")).toBe("string");
  expect(typeof parseSourceValue("vcvs", "1A")).toBe("string");
});

test("controlled source placement checks the sense selection and rotates all four pins", async ({ page }) => {
  await page.goto(app);
  await button(page, "CCCS").click();
  await button(page, "Place CCCS").click();
  await page.locator("#component-value").fill("2");
  await button(page, "Choose position").click();
  await expect(page.locator("#component-error")).toContainText("Choose a voltage source");
  await page.keyboard.press("Escape");
  await button(page, "2D layer").click();
  await button(page, "VCCS").click();
  await button(page, "Place VCCS").click();
  await page.locator("#component-value").fill("-2 mS");
  await expect(page.locator("#si-value")).toHaveText("-0.002 S");
  await button(page, "Choose position").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.locator(".vccs.selected .value")).toContainText("-2 mS");
  const pins = page.locator(".vccs.selected circle");
  const coords = () => pins.evaluateAll(elements => elements.map(p =>
    [p.getAttribute("data-id"), Math.sign(+p.getAttribute("cx")!), Math.sign(+p.getAttribute("cy")!)]));
  const before = await coords();
  expect(before.map(p => p.slice(1))).toEqual([[-1, 0], [1, 0], [0, 1], [0, -1]]);
  await page.locator("#grid").press("r");
  const after = await coords();
  expect(after.map(p => p[0])).toEqual(before.map(p => p[0]));
  expect(after.map(p => p.slice(1))).toEqual([[0, 1], [0, -1], [1, 0], [-1, 0]]);
});

test("semiconductor pin previews and opt-in values fit narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto(app);
  for (const [part, order, values] of [
    ["Diode", "A K", "IS=1e-14 · N=1"],
    ["NPN", "C B E", "IS=1e-15 · BF=100"],
    ["PNP", "C B E", "IS=1e-15 · BF=100"],
    ["NMOS", "D G S B", "VTO=0.5 · KP=0.0001"],
    ["PMOS", "D G S B", "VTO=-0.5 · KP=0.0001"],
  ]) {
    await button(page, part).click();
    await expect(page.locator("#part-pins text")).toHaveText(order.split(" "));
    await button(page, "Place " + (part === "Diode" ? "diode" : part)).click();
    const form = page.locator("#component-dialog");
    await expect(form.locator("#model-fields input").first()).toHaveValue("");
    await button(page, "Load illustrative values").click();
    await expect(page.locator("#si-value")).toContainText(values);
    expect(await form.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
  }
});
