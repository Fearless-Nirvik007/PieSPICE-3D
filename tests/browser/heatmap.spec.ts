import { expect, test, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { start } from "./workspace-server";

test.use({ offline: false });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const divider = "examples/two-layer-divider.piespice.json";
const rc = "examples/two-layer-rc-pulse.piespice.json";
const ticks = (page: Page) => page.locator("#heatmap-ticks span");
const caption = (page: Page) => page.locator("#heatmap-caption");
async function open(page: Page, file = divider) {
  await page.locator("#open-project").setInputFiles(file);
  await expect(page.locator(".component").first()).toBeVisible();
  await button(page, "3D stack").click();
}
async function simulate(page: Page, name: string) {
  await button(page, "Simulate").click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}
async function value(target: Locator) {
  await expect(target).toHaveAttribute("data-heat", /.+/);
  return Number(await target.getAttribute("data-heat"));
}
async function color(target: Locator) {
  return target.evaluate(el => getComputedStyle(el).color);
}

test("voltage follows every solved UUID in 3D and current uses signed device readings only", async ({ page }) => {
  const stop = await start(page);
  try {
    let jobs = 0;
    page.on("request", r => { if (r.url().includes("/ngspice/")) jobs++; });
    await open(page);
    await expect(button(page, "Heatmap")).toBeDisabled();
    const pending = page.waitForResponse("**/ngspice/op");
    await button(page, "Run").click();
    const result = await (await pending).json();
    await button(page, "Heatmap").click();
    await expect(ticks(page)).toHaveText(["-200 mV", "0 V", "200 mV"]);
    await expect(page.locator(".wire[data-heat]")).toHaveCount(6);
    await expect(page.locator(".via[data-heat]")).toHaveCount(2);
    await expect(page.locator(".landing[data-heat]")).toHaveCount(4);
    await expect(page.locator(".component circle[data-heat]")).toHaveCount(7);
    const colored = page.locator("#projection [data-heat]");
    for (const [id, node, number] of await colored.evaluateAll(elements =>
      elements.map(el => ["data-id", "data-node", "data-heat"].map(key => el.getAttribute(key)!)))) {
      expect(node).toBe(result.mapping.voltage_by_id[id]);
      expect(Number(number)).toBeCloseTo(node === "0" ? 0 : result.readings[node], 12);
    }
    const midpoint = page.locator(".wire[data-node='v(n2)']");
    expect(await value(midpoint)).toBeCloseTo(.15, 12);
    await expect(midpoint).toHaveText("150 mV");
    await expect(page.locator(".ground circle")).toHaveAttribute("data-heat", "0");
    const original = await color(midpoint);
    await button(page, "Zoom in").click();
    await button(page, "2D layer").click();
    await expect(midpoint).toHaveCount(0);
    await page.locator("#plan-layer").selectOption("2");
    expect(await color(midpoint)).toBe(original);
    await button(page, "3D stack").click();
    await button(page, "Current").click();
    await expect(ticks(page)).toHaveText(["-5 µA", "0 A", "5 µA"]);
    await expect(colored).toHaveCount(3);
    await expect(page.locator(".wire[data-heat], .via[data-heat], circle[data-heat]")).toHaveCount(0);
    const source = page.locator(".component.source");
    expect(await value(source)).toBeCloseTo(-5e-6, 15);
    expect(await color(source)).toBe("rgb(71, 161, 255)");
    for (const part of await page.locator(".resistor").all()) {
      expect(await value(part)).toBeCloseTo(5e-6, 15);
      expect(await color(part)).toBe("rgb(255, 113, 71)");
    }
    await button(page, "Isolate").click();
    await expect(source).toHaveCount(0);
    await expect(ticks(page)).toHaveText(["-5 µA", "0 A", "5 µA"]);
    await button(page, "Close heatmap").click();
    await expect(colored).toHaveCount(0);
    await expect(page.locator(".resistor .value").first()).toContainText("kΩ");
    await expect(button(page, "Undo")).toBeDisabled();
    await expect(page.locator("#unsaved")).toBeHidden();
    expect(jobs).toBe(1);
  } finally { await stop(); }
});

test("unsolved junctions stay distinct from ground and all-zero frames have a finite scale", async ({ page }) => {
  const stop = await start(page);
  try {
    const project = JSON.parse(readFileSync(divider, "utf8"));
    const { circuit, drawing } = project;
    circuit.components.find((p: {reference: string}) => p.reference === "V1").parameters[0].value_si = 0;
    const id = randomUUID();
    circuit.junctions.push({ id, layer_id: circuit.layers[1].id, x: -5, y: 0 });
    drawing.order.push(id);
    drawing.junctions.push({ id, name: "J1" });
    drawing.next.junction++;
    await page.locator("#open-project").setInputFiles({
      name: "zero.piespice.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)),
    });
    await expect(page.locator(".junction circle")).toHaveCount(1);
    await button(page, "Run").click();
    await expect(button(page, "Heatmap")).toBeEnabled();
    await simulate(page, "Heatmap");
    await expect(page.locator(".junction circle.unsolved")).toHaveCount(1);
    await expect(page.locator(".junction [data-heat]")).toHaveCount(0);
    await expect(ticks(page)).toHaveText(["0 V"]);
    await expect(page.locator(".ground circle")).toHaveAttribute("data-heat", "0");
    expect(await color(page.locator(".wire").first())).toBe("rgb(175, 190, 208)");
    await button(page, "Current").click();
    await expect(ticks(page)).toHaveText(["0 A"]);
    await expect(page.locator("#heatmap-note")).toContainText("all zero");
    await page.setViewportSize({ width: 320, height: 760 });
    expect(await page.locator("#heatmap-bar").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await button(page, "Voltage").press("Enter");
    await expect(ticks(page)).toHaveText(["0 V"]);
  } finally { await stop(); }
});

test("DC sign changes share one scale with waveform and probe, edits clear the overlay", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page);
    await simulate(page, "DC sweep");
    await page.locator("#sweep-command").fill(".dc V1 -0.2 0.2 0.1");
    await button(page, "Run sweep").click();
    await button(page, "Heatmap").click();
    await button(page, "Current").click();
    const source = page.locator(".component.source");
    await expect(source).toContainText("V1 · 5 µA");
    await button(page, "Probe").click();
    await page.locator("#probe-target").selectOption({ label: "I · V1" });
    await button(page, "Inspect point 2").click();
    await expect(page.locator("#probe-reading strong")).toHaveText("2.5 µA");
    await expect(source).toContainText("V1 · 2.5 µA");
    await expect(ticks(page)).toHaveText(["-5 µA", "0 A", "5 µA"]);
    await button(page, "Waveforms").click();
    await page.getByRole("slider", { name: "Waveform cursor" }).press("End");
    await expect(caption(page)).toHaveText("V1 = 200 mV");
    await expect(page.locator("#probe-reading strong")).toHaveText("-5 µA");
    expect(await color(source)).toBe("rgb(71, 161, 255)");
    await button(page, "Done").click();
    await page.locator("#object-list").selectOption("V1");
    await page.locator("#grid").press("e");
    await page.locator("#component-value").fill("-0.4");
    await button(page, "Apply changes").click();
    await expect(button(page, "Heatmap")).toBeDisabled();
    await expect(page.locator("#heatmap-bar")).toBeHidden();
    await expect(caption(page)).toBeEmpty();
    await expect(page.locator("#projection [data-heat]")).toHaveCount(0);
    await button(page, "Undo").click();
    await expect(button(page, "Heatmap")).toBeDisabled();
  } finally { await stop(); }
});

test("AC magnitudes and scales cover all frequencies and parameter runs", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page, rc);
    await simulate(page, "Parameter sweep");
    await page.locator("#analysis-kind").selectOption("ac");
    await page.locator("#ac-command").fill(".ac dec 1 1 10k");
    await page.locator("#ac-phase").fill("-150");
    await page.locator("#step-command").fill(".step param C1 list 10n 100n 1u");
    await button(page, "Run parameter sweep").click();
    await button(page, "Heatmap").click();
    await expect(page.locator("#heatmap-note")).toContainText("AC magnitude");
    await expect(page.locator("#heatmap-ramp")).toHaveCSS("background-image", /linear-gradient/);
    await expect(ticks(page)).toHaveText(["0 V", "1 V"]);
    await button(page, "Current").click();
    const peak = Number((await ticks(page).last().getAttribute("title"))!.split(" ")[0]);
    const expected = (freq: number, c: number) => 1 / Math.hypot(10000, 1 / (2 * Math.PI * freq * c));
    expect(peak).toBeCloseTo(expected(1e4, 1e-6), 12);
    await page.getByLabel("Frequency sample").selectOption({ index: 3 });
    const cap = page.locator(".capacitor");
    expect(await value(cap)).toBeCloseTo(expected(1000, 1e-8), 12);
    await page.getByLabel("Parameter run", { exact: true }).selectOption("2");
    await expect(caption(page)).toHaveText("C1 = 1 µF · f = 1000 Hz");
    expect(await value(cap)).toBeCloseTo(expected(1000, 1e-6), 12);
    expect(Number((await ticks(page).last().getAttribute("title"))!.split(" ")[0])).toBe(peak);
  } finally { await stop(); }
});

test("adaptive transient cursor follows native samples and failed replacements clear the last colors", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page, rc);
    await simulate(page, "Transient");
    await page.locator("#tran-command").fill(".tran 20u 8m");
    await page.locator("#pulse-source").selectOption({ index: 1 });
    await page.locator("#pulse-command").fill("PULSE(0 1 1m 100u 100u 3m 10m)");
    const pending = page.waitForResponse("**/ngspice/tran");
    await button(page, "Run transient").click();
    const data = await (await pending).json();
    await button(page, "Heatmap").click();
    await button(page, "Current").click();
    const cap = page.locator(".capacitor");
    const id = (await cap.getAttribute("data-id"))!;
    for (const index of [0, 80, 175, data.points.length - 1]) {
      await page.getByLabel("Time sample").selectOption({ index });
      expect(await value(cap)).toBe(data.points[index].mapping.devices[id].current_a);
    }
    await expect(caption(page)).toHaveText("t = 8 ms");
    await page.route("**/ngspice/tran", route => route.abort());
    await button(page, "Run").click();
    await expect(page.locator("#results-view")).toHaveAttribute("data-state", "error");
    await expect(button(page, "Heatmap")).toBeDisabled();
    await expect(page.locator("#projection [data-heat]")).toHaveCount(0);
    await expect(page.locator("#heatmap-bar")).toBeHidden();
  } finally { await stop(); }
});

test("signed semiconductor currents and a stepped model agree with the selected operating point", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page, "examples/semiconductor-bias.piespice.json");
    await simulate(page, "Parameter sweep");
    await page.locator("#step-command").fill(".step param M1.KP list 100u 200u");
    await button(page, "Run parameter sweep").click();
    await button(page, "Heatmap").click();
    await button(page, "Current").click();
    await expect(caption(page)).toHaveText("M1.kp = 100 µA/V²");
    const peak = Number((await ticks(page).last().getAttribute("title"))!.split(" ")[0]);
    // V1 supplies M1 and the collector of Q1 on the other layer.
    expect(Math.abs(peak - (250e-6 + 11.872e-6))).toBeLessThan(1e-10);
    for (const [family, amps] of [
      ["diode", 118.72e-6], ["npn", 11.872e-6], ["pnp", -11.872e-6],
      ["nmos", 125e-6], ["pmos", -125e-6],
    ] as const) {
      expect(Math.abs(await value(page.locator(".component." + family)) / amps - 1)).toBeLessThan(1e-4);
    }
    await button(page, "Inspect point 2").click();
    const drain = await value(page.locator(".nmos"));
    expect(Math.abs(drain - 250e-6)).toBeLessThan(3e-12);
    expect(await value(page.locator(".source").filter({ hasText: "V1 ·" }))).toBe(-peak);
    expect(Math.abs(drain + await value(page.locator(".npn")) - peak)).toBeLessThan(3e-12);
    expect(await value(page.locator(".pmos"))).toBeCloseTo(-125e-6, 10);
    await button(page, "Voltage").click();
    await expect(ticks(page)).toHaveText(["-1 V", "0 V", "1 V"]);
    expect(await value(page.locator(".pmos circle[data-terminal=G]"))).toBeCloseTo(-1, 12);
    expect(await value(page.locator(".nmos circle[data-terminal=G]"))).toBeCloseTo(1, 12);
  } finally { await stop(); }
});
