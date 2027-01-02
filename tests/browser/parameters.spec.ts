import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { start } from "./workspace-server";

test.use({ offline: false });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const run = (page: Page) => button(page, "Run parameter sweep");
const rows = (page: Page) => page.locator("#results-view tbody tr");
const command = (page: Page) => page.locator("#step-command");
const parameter = (page: Page) => page.getByLabel("Parameter run", { exact: true });
const legend = (page: Page) => page.locator(".wave-legend");

async function open(page: Page, name = "two-layer-divider") {
  await page.locator("#open-project").setInputFiles("examples/" + name + ".piespice.json");
  await expect(page.locator(".component").first()).toBeVisible();
  await button(page, "Simulate").click();
  await page.getByRole("menuitem", { name: "Parameter sweep", exact: true }).click();
  await expect(page.locator("#step-enabled")).toBeChecked();
}

test("range, named constants and independent divider solutions agree without changing the drawing", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page);
    await page.locator("#step-target").selectOption("R2");
    await page.locator("#step-start").fill("10k");
    await page.locator("#step-stop").fill("30k");
    await page.locator("#step-increment").fill("10k");
    await expect(command(page)).toHaveValue(".step param R2 10k 30k 10k");
    const bodies: string[] = [];
    page.on("request", req => { if (req.url().endsWith("/ngspice/op")) bodies.push(req.postData()!); });
    await run(page).click();
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).first().locator("td")).toHaveText(["1", "10 kΩ", "100 mV", "10 µA"]);
    await expect(rows(page).last().locator("td")).toHaveText(["3", "30 kΩ", "150 mV", "5 µA"]);
    for (let i = 0; i < 3; i++) {
      const load = 10000 * (i + 1);
      const amps = 0.2 / (10000 + load);
      const cells = rows(page).nth(i).locator("td");
      expect(Number((await cells.nth(2).getAttribute("title"))!.split(" ")[0])).toBeCloseTo(amps * load, 12);
      expect(Number((await cells.nth(3).getAttribute("title"))!.split(" ")[0])).toBeCloseTo(amps, 15);
    }
    await button(page, "2D layer").click();
    await page.locator("#plan-layer").selectOption("2");
    await button(page, "Probe").click();
    await page.locator("#probe-target").selectOption({ label: "I · R2" });
    await button(page, "Waveforms").click();
    await page.getByRole("slider", { name: "Waveform cursor" }).press("End");
    await expect(page.locator("#probe-reading strong")).toHaveText("5 µA");
    await expect(legend(page)).toHaveText("V(R2) 150 mV");
    await page.locator("#probe-done").click();
    await button(page, "Analysis settings").click();
    await page.locator("#step-constants").fill(".param low=10k high=30k");
    await command(page).fill(".STEP PARAM r2 list {low} 20k {high}");
    await run(page).click();
    await expect(rows(page)).toHaveCount(3);
    expect(bodies).toHaveLength(6);
    expect(bodies.slice(0, 3)).toEqual(bodies.slice(3));
    await expect(page.locator("#log-view")).toContainText(".step param R2 list {low} 20k {high}");
    await button(page, "Analysis settings").click();
    await page.locator("#step-enabled").uncheck();
    await button(page, "Run operating point").click();
    await expect(page.getByRole("table", { name: "DC operating point" })).toBeVisible();
    expect(bodies[6]).toBe(bodies[2]);
    await expect(page.locator("#unsaved")).toBeHidden();
    await expect(button(page, "Undo")).toBeDisabled();
  } finally { await stop(); }
});

test("AC capacitance cases overlay their native gain curves and retain the original netlist", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page, "two-layer-rc-pulse");
    await page.locator("#analysis-kind").selectOption("ac");
    await page.locator("#ac-command").fill(".ac dec 1 1 10k");
    await command(page).fill(".step param C1 list 10n 100n 1u");
    const jobs: string[] = [];
    await page.route("**/ngspice/ac", async route => {
      const reply = await route.fetch();
      jobs.push((await reply.json()).job);
      await route.fulfill({ response: reply });
    });
    await run(page).click();
    await expect(parameter(page).locator("option")).toHaveCount(3);
    await button(page, "Waveforms").click();
    await page.getByLabel("Waveform quantity").selectOption("gain");
    await page.getByLabel("Compare trace").selectOption("case:2");
    await page.getByLabel("Frequency sample").selectOption({ index: 3 });
    const gain = (c: number) => Number((-10 * Math.log10(1 + (2 * Math.PI * 1000 * 10000 * c) ** 2)).toFixed(6));
    await expect(legend(page).locator(".series-0")).toContainText("10 nF " + gain(1e-8) + " dB");
    await expect(legend(page).locator(".series-1")).toContainText("1 µF " + gain(1e-6) + " dB");
    await parameter(page).selectOption("1");
    await expect(page.getByLabel("Frequency sample")).toHaveValue("4 · 1000 Hz");
    await expect(legend(page).locator(".series-0")).toContainText("100 nF " + gain(1e-7) + " dB");
    expect(new Set(jobs).size).toBe(3);
    for (const [index, job] of jobs.entries()) {
      const deck = readFileSync(join("runs", job, "ac", "input.cir"), "ascii");
      expect(deck).toContain(".ac dec 1 1 10000");
      expect(deck).not.toContain(".step");
      expect(Number(deck.match(/^C1 \S+ \S+ (\S+)/m)![1])).toBe([1e-8, 1e-7, 1e-6][index]);
    }
    await page.locator("#netlist").click();
    await expect(page.locator("#netlist-text")).toContainText("C1 N1 0 1e-7");
  } finally { await stop(); }
});

test("adaptive transient comparisons keep separate time grids and never invent a cursor value", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page, "two-layer-rc-pulse");
    await page.locator("#analysis-kind").selectOption("tran");
    await page.locator("#tran-command").fill(".tran 20u 8m");
    await page.locator("#pulse-source").selectOption({ index: 1 });
    await page.locator("#pulse-command").fill("PULSE(0 1 1m 100u 100u 3m 10m)");
    await command(page).fill(".step param V1 list 1 2");
    await expect(run(page)).toBeDisabled();
    await command(page).fill(".step param C1 list 1n 1u");
    const times: number[][] = [];
    await page.route("**/ngspice/tran", async route => {
      const reply = await route.fetch();
      times.push((await reply.json()).points.map((p: { time_s: number }) => p.time_s));
      await route.fulfill({ response: reply });
    });
    await run(page).click();
    await button(page, "Waveforms").click();
    await page.getByLabel("Compare trace").selectOption("case:1");
    for (const [i, samples] of times.entries()) {
      const d = await page.locator(".wave-series path").nth(i).getAttribute("d");
      expect(d!.split("L")).toHaveLength(samples.length);
    }
    const index = times[0].findIndex(t => !times[1].includes(t));
    expect(index).toBeGreaterThan(0);
    await page.getByLabel("Time sample", { exact: true }).selectOption({ index });
    await expect(legend(page).locator(".series-1")).toContainText("No sample");
    await expect(page.locator(".wave-cursor circle")).toHaveCount(1);
    await parameter(page).selectOption("1");
    await button(page, "Time").click();
    await expect(rows(page)).toHaveCount(times[1].length);
  } finally { await stop(); }
});

test("source sweeps reject an overridden parameter and compare different loads on a narrow screen", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page, "one-layer-divider");
    await page.setViewportSize({ width: 320, height: 760 });
    await page.locator("#analysis-kind").selectOption("dc");
    await page.locator("#sweep-command").fill(".dc V1 0 0.2 0.1");
    await command(page).fill(".step param V1 list 0 1");
    await expect(run(page)).toBeDisabled();
    await command(page).fill(".step param R2 30k 10k -10k");
    await expect(run(page)).toBeEnabled();
    expect(await page.locator("#analysis-dialog").evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
    await run(page).click();
    await expect(parameter(page)).toBeVisible();
    await page.getByLabel("Sweep device").selectOption({ index: 1 });
    await expect(rows(page).last()).toContainText("150 mV");
    await parameter(page).selectOption("2");
    await expect(rows(page).last()).toContainText("100 mV");
    await button(page, "Waveforms").click();
    await page.getByLabel("Compare trace").selectOption("case:0");
    await page.getByRole("slider", { name: "Waveform cursor" }).press("End");
    await expect(legend(page)).toContainText("150 mV");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally { await stop(); }
});

test("model field changes only the selected NMOS coefficient", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page, "semiconductor-bias");
    await command(page).fill(".step param M1.kp list 100u 200u");
    await run(page).click();
    await expect(rows(page)).toHaveCount(2);
    for (const i of [0, 1]) {
      const label = await rows(page).nth(i).locator("td").last().getAttribute("title");
      expect(Number(label!.split(" ")[0])).toBeCloseTo((i + 1) * 125e-6, 9);
    }
    await button(page, "Devices").click();
    const other = rows(page).filter({ hasText: "M2" });
    const initial = await other.innerText();
    await page.getByLabel("Sweep point").selectOption({ index: 1 });
    await expect(other).toHaveText(initial.replaceAll("\t", ""));
  } finally { await stop(); }
});

test("invalid ranges, ambiguous bindings and unsupported directives cannot start a job", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page);
    const sent: string[] = [];
    page.on("request", r => sent.push(r.url()));
    const input = command(page);
    for (const line of [".step param R2 1 2 0", ".step param R2 1 12 3", ".step param R2 list 0 10k",
      ".step param R2 1 33 1", ".step param R2 list 1 2 1", ".step param R2 list 1 1",
      ".step param R2 list -1 1", ".step param R2 list 1e-999 3", ".step param R2 list 1 {missing}",
      ".step param R2 list 1 2 .end", ".step param R3 1 2 1", ".step param R1.w 1 2 1", ".include x"]) {
      await input.fill(line);
      await expect(run(page)).toBeDisabled();
    }
    await input.fill(".step param R2 list 10k {hi}");
    await page.locator("#step-constants").fill(".param hi=20k HI=30k");
    await expect(run(page)).toBeDisabled();
    await page.locator("#step-constants").fill(".param hi=20k");
    await expect(run(page)).toBeEnabled();
    expect(sent).toEqual([]);
    await page.locator("#step-constants").fill("");
    await input.fill(".step param V1 -0.3 0.3 0.1");
    await run(page).click();
    await expect(rows(page)).toHaveCount(7);
    await expect(rows(page).nth(3).locator("td")).toHaveText(["4", "0 V", "0 V", "0 A"]);
  } finally { await stop(); }
});

test("a replayed second job withholds the first result and skips the rest", async ({ page }) => {
  const stop = await start(page);
  try {
    await open(page);
    await command(page).fill(".step param R2 list 10k 20k 30k");
    let count = 0, replay = "";
    await page.route("**/ngspice/op", async route => {
      if (!count++) replay = await (await route.fetch()).text();
      await route.fulfill({ body: replay, contentType: "application/json" });
    });
    await run(page).click();
    await expect(page.locator("#results-view")).toHaveAttribute("data-state", "error");
    await expect(page.locator("#results-view")).toContainText("Run 2/3 · R2 = 20 kΩ");
    await expect(page.locator("#results-view table")).toHaveCount(0);
    await expect(button(page, "Probe")).toBeDisabled();
    expect(count).toBe(2);
    await page.unroute("**/ngspice/op");
    await button(page, "Run").click();
    await expect(rows(page)).toHaveCount(3);
    await button(page, "Waveforms").click();
    await button(page, "L2 Layer 2").click();
    await page.locator("#object-list").selectOption("R2");
    await page.locator("#grid").press("e");
    await page.locator("#component-name").fill("R8");
    await button(page, "Apply changes").click();
    await expect(page.locator(".wave-host")).toHaveCount(0);
    await button(page, "Analysis settings").click();
    await expect(command(page)).toHaveValue(".step param R8 list 10k 20k 30k");
  } finally { await stop(); }
});

test("a circuit edit during a parameter job discards late data and stops the remaining runs", async ({ page }) => {
  const stop = await start(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  try {
    await open(page);
    await command(page).fill(".step param R2 list 10k 20k 30k");
    let count = 0;
    await page.route("**/ngspice/op", async route => {
      count++;
      const response = await route.fetch();
      await gate;
      await route.fulfill({ response });
    });
    await run(page).click();
    await expect(page.locator("#results-view")).toContainText("Run 1/3");
    await page.locator("#object-list").selectOption("V1");
    await page.locator("#grid").press("e");
    await page.locator("#component-value").fill("0.4");
    await button(page, "Apply changes").click();
    release();
    await expect(button(page, "Run")).toBeEnabled();
    await expect(page.locator("#results-view")).toHaveAttribute("data-state", "stale");
    await expect(rows(page)).toHaveCount(0);
    expect(count).toBe(1);
  } finally {
    release();
    await stop();
  }
});
