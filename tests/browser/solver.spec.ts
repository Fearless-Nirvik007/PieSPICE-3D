import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyDivider } from "./divider-verification";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("standalone HTML explains startup without connecting to a service", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  const url = pathToFileURL("dist/PieSPICE-3D.html").href;
  await page.goto(url);
  await button(page, "Check ngspice").click();
  await expect(page.locator("#log-view")).toContainText("Start-PieSPICE.cmd");
  await expect(button(page, "Run")).toBeDisabled();
  await expect(button(page, "Probe")).toBeDisabled();
  expect(requests).toEqual([url]);
});

test.describe("local solver workspace", () => {
  test.use({ offline: false });

  async function start(page: Page, missing = false) {
    const env = { ...process.env };
    if (missing) env.NGSPICE = join(process.cwd(), "missing-solver");
    const server = spawn("python", ["-m", "core.workspace", "--no-browser"], {
      windowsHide: true, stdio: ["ignore", "pipe", "inherit"], env,
    });
    const stopped = once(server, "exit");
    const stop = async () => {
      if (server.exitCode === null && server.signalCode === null) server.kill();
      await stopped;
    };
    try {
      const line = await Promise.race([
        once(server.stdout, "data").then(([data]) => String(data).split(/\r?\n/)[0]),
        stopped.then(() => { throw new Error("Local workspace closed before startup"); }),
      ]);
      expect(line).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      await page.route("**/*", route => route.request().url().startsWith(line) ?
        route.continue() : route.abort());
      await page.goto(line);
      return stop;
    } catch (error) {
      await stop();
      throw error;
    }
  }

  test("two-layer LC divider shows signed branch vectors and ideal DC probe methods", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/two-layer-lc-divider.piespice.json");
      await expect(page.locator(".inductor")).toHaveCount(1);
      await page.locator("#netlist").click();
      expect(await page.locator("#netlist-text").textContent()).toBe([
        "* PieSPICE 3D", "C1 N1 0 0.000001", "L1 N2 N3 0.001",
        "R1 N3 N1 10000", "R2 N1 0 30000", "V1 N2 0 DC 0.2", ".end", "",
      ].join("\n"));
      await button(page, "Run").click();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(5);
      await expect(rows.nth(3).locator("td")).toHaveText(["I(L1)", "5 µA", "Into pin 1", "L1.1 · L1.2"]);
      await button(page, "Devices").click();
      await expect(rows.nth(0).locator("td")).toHaveText(["C1", "150 mV", "0 A", "1 → 2 · DC open"]);
      await expect(rows.nth(1).locator("td")).toHaveText(["L1", "0 V", "5 µA", "1 → 2 · ngspice"]);
      await button(page, "Probe").click();
      await page.locator("#probe-target").selectOption({ label: "I · C1" });
      await expect(page.locator("#probe-reading")).toHaveText("0 A 1 → 2 · DC open");
      await button(page, "3D stack").click();
      await page.locator("#probe-target").selectOption({ label: "I · L1" });
      await expect(page.locator("#probe-reading")).toHaveText("5 µA 1 → 2 · ngspice");
      await page.locator("#probe-done").click();
      await page.locator("#object-list").selectOption("L1");
      await page.locator("#grid").press("e");
      await page.locator("#component-value").fill("10 mH");
      await button(page, "Apply changes").click();
      await expect(button(page, "Probe")).toBeDisabled();
      await expect(rows).toHaveCount(0);
    } finally {
      await stop();
    }
  });

  test("controlled sources match the hand-written deck and signed DC outputs on both layers", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/controlled-sources.piespice.json");
      await expect(page.locator(".ccvs")).toHaveCount(1);
      await page.locator("#netlist").click();
      expect(await page.locator("#netlist-text").textContent()).toBe([
        "* PieSPICE 3D", "E1 N1 0 N2 0 2", "F1 N3 0 V1 3", "G1 N4 0 N2 0 0.002",
        "H1 N5 0 V1 4000", "I1 0 N2 DC 0.001", "R1 N2 N6 1000", "R2 N1 0 1000",
        "R3 N4 0 1000", "R4 N3 0 1000", "R5 N5 0 1000", "V1 N6 0 DC 0", ".end", "",
      ].join("\n"));
      const response = page.waitForResponse("**/ngspice/op");
      await button(page, "Run").click();
      const reply = await response;
      const data = await reply.json();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(9);
      await expect(rows.nth(6).locator("td")).toHaveText(["I(E1)", "-2 mA", "Into source (+)", "E1.+ · E1.-"]);
      await button(page, "Devices").click();
      for (const [i, fields] of [
        ["E1", "2 V", "-2 mA", "+ → − · ngspice"], ["F1", "-3 V", "3 mA", "+ → − · gain × Ictrl"],
        ["G1", "-2 V", "2 mA", "+ → − · gm × Vctrl"], ["H1", "4 V", "-4 mA", "+ → − · ngspice"],
        ["I1", "-1 V", "1 mA", "+ → − · DC setting"],
      ].entries()) await expect(rows.nth(i).locator("td")).toHaveText(fields);
      await button(page, "3D stack").click();
      await button(page, "Probe").click();
      const probe = async (label: string, value: string) => {
        await page.locator("#probe-target").selectOption({ label });
        await expect(page.locator("#probe-reading strong")).toHaveText(value);
      };
      await probe("I · F1", "3 mA");
      await probe("I · H1", "-4 mA");
      await button(page, "2D layer").click();
      await page.locator("#plan-layer").selectOption("1");
      await probe("I · G1", "2 mA");
      await probe("V · E1.C+", "1 V");
      await probe("V · E1.C-", "0 V");
      await probe("I · I1", "1 mA");
      await page.locator("#probe-done").click();
      const id = reply.request().postDataJSON().components.find((p: { reference: string }) => p.reference === "E1").id;
      const pins = data.mapping.devices[id].terminal_ids;
      [pins[2], pins[3]] = [pins[3], pins[2]];
      await page.route("**/ngspice/op", route => route.fulfill({ json: data }), { times: 1 });
      await button(page, "Run").click();
      await expect(page.locator("#results-view")).toContainText("do not match this circuit");
      await expect(button(page, "Probe")).toBeDisabled();
    } finally {
      await stop();
    }
  });

  test("semiconductor currents match pin conventions across both layers and views", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/semiconductor-bias.piespice.json");
      await expect(page.locator(".npn")).toHaveCount(1);
      await page.locator("#netlist").click();
      await expect(page.locator("#netlist-text")).toContainText(".model PS_Q2 PNP (IS=1e-15 BF=100)");
      const response = page.waitForResponse("**/ngspice/op");
      await button(page, "Run").click();
      const reply = await response;
      const data = await reply.json();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(13);
      await expect(rows.filter({ hasText: "PMOS" })).toContainText("−ID");
      await button(page, "Devices").click();
      await expect(rows).toHaveCount(9);
      for (const [ref, amps, method] of [
        ["D1", 118.72e-6, "VAK · into A"], ["M1", 125e-6, "VDS · into D"],
        ["M2", -125e-6, "VDS · into D"], ["Q1", 11.872e-6, "VCE · into C"],
        ["Q2", -11.872e-6, "VCE · into C"],
      ] as const) {
        const cells = rows.filter({ hasText: ref }).locator("td");
        await expect(cells.nth(3)).toHaveText(method);
        expect(Number.parseFloat((await cells.nth(2).getAttribute("title"))!)).toBeCloseTo(amps, 8);
      }
      await button(page, "3D stack").click();
      await button(page, "Probe").click();
      const target = page.locator("#probe-target");
      const reading = page.locator("#probe-reading strong");
      await target.selectOption({ label: "I · Q2" });
      await expect(reading).toHaveText(/^-11\.87.*µA/);
      await button(page, "2D layer").click();
      await page.locator("#plan-layer").selectOption("1");
      await target.selectOption({ label: "V · M1.G" });
      await expect(reading).toHaveText("1 V");
      await target.selectOption({ label: "I · M2" });
      await expect(reading).toHaveText(/^-125.*µA/);
      await page.locator("#probe-done").click();
      const id = reply.request().postDataJSON().components.find((p: { reference: string }) => p.reference === "M2").id;
      data.mapping.devices[id].current_a *= -1;
      await page.route("**/ngspice/op", route => route.fulfill({ json: data }), { times: 1 });
      await button(page, "Run").click();
      await expect(page.locator("#results-view")).toContainText("do not match this circuit");
      await expect(button(page, "Probe")).toBeDisabled();
    } finally {
      await stop();
    }
  });

  test("Simulate checks the executable without submitting the open drawing or changing results", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/two-layer-divider.piespice.json");
      await expect(page.locator(".wire")).toHaveCount(6);
      await button(page, "Output").click();
      await button(page, "Simulate").click();
      const sent = page.waitForRequest("**/ngspice/check");
      await page.getByRole("menuitem", { name: "Check ngspice" }).click();
      const request = await sent;
      expect(request.method()).toBe("POST");
      expect(request.postData()).toBeNull();
      const log = page.locator("#log-view");
      await expect(log).toBeVisible();
      await expect(log).toContainText(/ngspice \d+.*2 of 2 reference checks passed/);
      await expect(log.locator("tbody tr")).toHaveText(["10 kΩ0.1 V-10 µA", "30 kΩ0.15 V-5 µA"]);
      await expect(log).toContainText("runs/ngspice-");
      await expect(page.locator(".wire")).toHaveCount(6);
      await expect(page.locator("#unsaved")).toBeHidden();
      await expect(button(page, "Undo")).toBeDisabled();
      await expect(button(page, "Run")).toBeEnabled();
      await page.locator("#results").click();
      await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
      await stop();
      await button(page, "Check ngspice").click();
      await expect(log).toContainText("Local workspace unavailable");
      await expect(log.locator("table")).toHaveCount(0);
      await expect(button(page, "Check ngspice")).toBeEnabled();
    } finally {
      await stop();
    }
  });

  test("missing executable shows actionable guidance without stale readings", async ({ page }) => {
    const stop = await start(page, true);
    try {
      await page.setViewportSize({ width: 320, height: 760 });
      await button(page, "Check ngspice").click();
      await expect(page.locator("#log-view")).toContainText("NGSPICE");
      await expect(page.locator("#solver-status")).toHaveText("ngspice · Check failed");
      await expect(page.locator("#log-view table")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    } finally {
      await stop();
    }
  });

  const example = "examples/two-layer-divider.piespice.json";
  async function load(page: Page) {
    await page.locator("#open-project").setInputFiles(example);
    await expect(page.locator("#project-name")).toHaveText("Two-layer divider");
  }
  async function editSource(page: Page) {
    await page.locator("#object-list").selectOption("V1");
    await page.locator("#grid").press("e");
    await page.locator("#component-value").fill("-0.4");
    await button(page, "Apply changes").click();
  }

  async function center(page: Page, selector: string) {
    // A view change replaces SVG children. Resolve and measure the current
    // target in one browser operation, including horizontal or vertical wires.
    return page.locator("#projection").evaluate((svg, query) => {
      const box = svg.querySelector(query)?.getBoundingClientRect();
      if (!box || (!box.width && !box.height)) throw new Error("Missing probe target " + query);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }, selector);
  }

  test("probe picks active pins, vias, wires and signed currents across views without edits", async ({ page }) => {
    const stop = await start(page);
    try {
      const posted: string[] = [];
      page.on("request", req => { if (req.method() === "POST") posted.push(req.url()); });
      await load(page);
      const probe = button(page, "Probe");
      await expect(probe).toBeDisabled();
      await button(page, "Run").click();
      await probe.click();
      const reading = page.locator("#probe-reading");
      const pick = async (selector: string, text: string) => {
        const p = await center(page, selector);
        await page.mouse.click(p.x, p.y);
        await expect(reading).toHaveText(text);
        await expect(page.locator("#projection .probed")).toHaveCount(1);
      };
      await pick(".source path", "-5 µA + → − · ngspice");
      await pick('.source [data-terminal="+"]', "200 mV V(N1) · vs ground");
      await pick(".landing.active", "200 mV V(N1) · vs ground");
      await pick(".ground path", "0 V Ground (0)");
      await page.locator("#layer-list").getByText("Layer 2").click();
      await expect(reading).toBeEmpty();
      await pick(".landing.active", "200 mV V(N1) · vs ground");
      await expect(page.locator(".landing.probed")).toHaveAttribute("data-layer", "2");
      await pick(".resistor path", "5 µA 1 → 2 · Ohm’s law");
      await button(page, "2D layer").click();
      await expect(page.locator(".resistor.probed")).toHaveCount(1);
      await pick('.resistor [data-terminal="2"]', "150 mV V(N2) · vs ground");
      await pick(".wire + .wire polyline", "150 mV V(N2) · vs ground");
      await expect(page.locator(".wire.probed")).toHaveCount(1);
      await page.locator("#grid").press("Escape");
      await expect(page.locator("#probe-bar")).toBeHidden();
      await expect(button(page, "Undo")).toBeDisabled();
      await expect(page.locator("#unsaved")).toBeHidden();
      expect(posted).toHaveLength(1);
    } finally {
      await stop();
    }
  });

  test("keyboard probe clears on edits and reruns, including a failed replacement", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      const grid = page.locator("#grid");
      const reading = page.locator("#probe-reading");
      await button(page, "Run").click();
      await expect(button(page, "Probe")).toBeEnabled();
      for (const k of ["p", "Home", "Shift+ArrowLeft", "ArrowLeft", "Enter"]) await grid.press(k);
      await expect(reading.locator("strong")).toHaveText("-5 µA");
      await editSource(page);
      await expect(reading).toBeEmpty();
      await expect(button(page, "Probe")).toBeDisabled();
      await button(page, "Run").click();
      await expect(button(page, "Probe")).toBeEnabled();
      await button(page, "Simulate").click();
      await page.getByRole("menuitem", { name: "Probe" }).click();
      const target = page.locator("#probe-target");
      await target.selectOption({ label: "I · V1" });
      await expect(reading.locator("strong")).toHaveText("10 µA");
      await page.locator("#layer-list").getByText("Layer 2").click();
      await target.selectOption({ label: "V · W3" });
      await expect(reading.locator("strong")).toHaveText("-300 mV");
      await target.selectOption({ label: "I · R2" });
      await expect(reading.locator("strong")).toHaveText("-10 µA");
      await page.route("**/ngspice/op", route => route.fulfill({ status: 409 }));
      await button(page, "Run").click();
      await expect(page.locator("#results-view")).toContainText("Another solver job");
      await expect(page.locator("#probe-bar")).toBeHidden();
      await expect(reading).toBeEmpty();
      await expect(button(page, "Probe")).toBeDisabled();
      await expect(page.locator(".probed")).toHaveCount(0);
    } finally {
      await stop();
    }
  });

  test("probe distinguishes unsolved junctions and unconnected crossings from zero volts", async ({ page }) => {
    const stop = await start(page);
    try {
      const project = JSON.parse(readFileSync(example, "utf8"));
      const { drawing, circuit } = project;
      const id = randomUUID();
      circuit.junctions.push({ id, layer_id: circuit.layers[1].id, x: -5, y: 0 });
      drawing.order.push(id);
      drawing.junctions.push({ id, name: "J1" });
      drawing.next.junction++;
      // W3 crosses W2 at (1, 5) without sharing an endpoint.
      drawing.routes[2].bends = [{ point: { x: 1, y: 7, z: 5 }, xFirst: true }];
      await page.locator("#open-project").setInputFiles({
        name: "crossing.piespice.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)),
      });
      await page.locator("#layer-list").getByText("Layer 2").click();
      await button(page, "2D layer").click();
      await button(page, "Run").click();
      await button(page, "Probe").click();
      const dot = await center(page, ".junction circle");
      await page.mouse.click(dot.x, dot.y);
      const reading = page.locator("#probe-reading");
      await expect(reading).toContainText("Unsolved conductor");
      const crossing = await center(page, ".wire polyline");
      await page.mouse.click(crossing.x, crossing.y);
      await expect(reading).toContainText("Choose V · W2 / V · W3");
      await expect(reading.locator("strong")).toHaveCount(0);
      await page.locator("#probe-target").selectOption({ label: "V · W3" });
      await expect(reading.locator("strong")).toHaveText("150 mV");
      await page.locator("#probe-target").selectOption({ label: "V · W2" });
      await expect(reading.locator("strong")).toHaveText("200 mV");
    } finally {
      await stop();
    }
  });

  test.describe("touch probe", () => {
    test.use({ hasTouch: true, viewport: { width: 320, height: 760 } });
    test("taps a source body and exits on a narrow screen", async ({ page }) => {
      const stop = await start(page);
      try {
        await load(page);
        await button(page, "Run").tap();
        await button(page, "Probe").tap();
        const p = await center(page, ".source path");
        await page.touchscreen.tap(p.x, p.y);
        await expect(page.locator("#probe-reading strong")).toHaveText("-5 µA");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        await button(page, "Done").tap();
        await expect(page.locator("#probe-bar")).toBeHidden();
      } finally {
        await stop();
      }
    });
  });

  for (const layers of [2, 1] as const) {
    test("divider-verification checks " + (layers === 2 ? "a 3D wire edit, undo and saved projects" :
      "the one-layer divider against the stack"), async ({ page }) => {
      const stop = await start(page);
      try {
        await verifyDivider(page, layers);
      } finally {
        await stop();
      }
    });
  }

  test("Run submits the committed circuit, computes all layers and invalidates old results", async ({ page }) => {
    const stop = await start(page);
    try {
      const posted: string[] = [];
      page.on("request", req => { if (req.method() === "POST") posted.push(req.url()); });
      await button(page, "Run").click();
      await expect(page.locator("#checks-view")).toContainText("No devices");
      expect(posted).toEqual([]);
      await load(page);
      await button(page, "2D layer").click();
      await button(page, "Isolate").click();
      const sent = page.waitForRequest("**/ngspice/op");
      await button(page, "Run").click();
      const circuit = (await sent).postDataJSON();
      expect(circuit.vias).toHaveLength(2);
      expect(circuit.wires).toHaveLength(6);
      expect(circuit).not.toHaveProperty("drawing");
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveText([
        "V(N1)200 mVGround (0)R1.1 · V1.+", "V(N2)150 mVGround (0)R1.2 · R2.1", "I(V1)-5 µAInto source (+)V1.+ · V1.-",
      ]);
      await expect(page.locator("#log-view")).toContainText(/runs\/op-.*Circuit revision [0-9a-f]{64}/);
      await expect(button(page, "Undo")).toBeDisabled();
      await expect(page.locator("#unsaved")).toBeHidden();
      await button(page, "3D stack").click();
      await expect(rows).toHaveCount(3);
      await editSource(page);
      await expect(rows).toHaveCount(0);
      await expect(page.locator("#results-view")).toContainText("Circuit changed");
      await button(page, "Simulate").click();
      await page.getByRole("menuitem", { name: "Run", exact: true }).click();
      await expect(rows).toHaveText([
        "V(N1)-400 mVGround (0)R1.1 · V1.+", "V(N2)-300 mVGround (0)R1.2 · R2.1", "I(V1)10 µAInto source (+)V1.+ · V1.-",
      ]);
      await button(page, "Devices").click();
      await expect(rows).toHaveText([
        "R1-100 mV-10 µA1 → 2 · Ohm’s law", "R2-300 mV-10 µA1 → 2 · Ohm’s law", "V1-400 mV10 µA+ → − · ngspice",
      ]);
      await expect(page.locator("#unsaved")).toBeVisible();
      await page.setViewportSize({ width: 320, height: 760 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      await page.setViewportSize({ width: 1280, height: 800 });
      await button(page, "Undo").click();
      await expect(rows).toHaveCount(0);
      await button(page, "Run").click();
      await expect(rows.nth(1)).toContainText("150 mV");
      await stop();
      await button(page, "Run").click();
      await expect(page.locator("#results-view")).toContainText("restart the local workspace");
      await expect(rows).toHaveCount(0);
    } finally {
      await stop();
    }
  });

  async function openSweep(page: Page) {
    await button(page, "Simulate").click();
    await page.getByRole("menuitem", { name: "DC sweep", exact: true }).click();
    await expect(page.locator("#analysis-dialog")).toBeVisible();
  }

  test("DC sweep checks both layers, probes each bias, and returns to the original .op", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      await button(page, "2D layer").click();
      await button(page, "Isolate").click();
      await openSweep(page);
      await page.locator("#sweep-start").fill("-200mV");
      await page.locator("#sweep-stop").fill("0.2 V");
      await page.locator("#sweep-step").fill("100m");
      await expect(page.locator("#sweep-command")).toHaveValue(".dc V1 -0.2 0.2 0.1");
      await expect(page.locator("#analysis-summary")).toContainText("5 points");
      const sent = page.waitForRequest("**/ngspice/dc");
      await button(page, "Run sweep").click();
      const body = (await sent).postDataJSON();
      expect(body.circuit.vias).toHaveLength(2);
      expect(body.sweep).toEqual({ source_id: body.circuit.components[0].id, start: -0.2, stop: 0.2, step: 0.1 });
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(5);
      await expect(rows.nth(0).locator("td")).toHaveText(["1", "-200 mV", "-200 mV", "5 µA"]);
      await page.getByLabel("Sweep device").selectOption({ index: 1 });
      await expect(rows.nth(4).locator("td")).toHaveText(["5", "200 mV", "150 mV", "5 µA"]);
      await button(page, "Probe").click();
      await page.locator("#probe-target").selectOption({ label: "I · V1" });
      await expect(page.locator("#probe-reading strong")).toHaveText("5 µA");
      await button(page, "Inspect point 5").click();
      await expect(page.locator("#probe-reading strong")).toHaveText("-5 µA");
      await page.locator("#probe-done").click();
      await button(page, "3D stack").click();
      await button(page, "Devices").click();
      await expect(rows.nth(1)).toContainText("150 mV");
      await page.getByLabel("Sweep point").selectOption({ index: 1 });
      await expect(rows.nth(1)).toContainText("-75 mV");
      await button(page, "SPICE").click();
      await expect(rows.nth(2)).toContainText("2.5 µA");
      await expect(button(page, "Undo")).toBeDisabled();
      await expect(page.locator("#unsaved")).toBeHidden();
      await button(page, "Run").click();
      await expect(rows).toHaveCount(5);
      await editSource(page);
      await expect(rows).toHaveCount(0);
      await expect(button(page, "Probe")).toBeDisabled();
      await button(page, "Undo").click();
      await button(page, "Analysis settings").click();
      await page.locator("#analysis-kind").selectOption("op");
      await button(page, "Run operating point").click();
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(1)).toContainText("150 mV");
    } finally {
      await stop();
    }
  });

  test("DC sweep directive and descending currents agree with the form on a narrow screen", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/controlled-sources.piespice.json");
      await expect(page.locator(".ccvs")).toHaveCount(1);
      await page.setViewportSize({ width: 320, height: 760 });
      await openSweep(page);
      const command = page.locator("#sweep-command");
      await command.fill(".DC i1 1m -1m -500u");
      await expect(page.locator("#analysis-summary")).toContainText("5 points");
      await expect(page.locator("#sweep-step")).toHaveValue("-500u");
      await expect(page.locator("#sweep-help")).toContainText("Amperes");
      expect(await page.locator("#analysis-dialog").evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true);
      await button(page, "Run sweep").click();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(5);
      await expect(rows.last().locator("td").last()).toHaveText("-1 mA");
      await expect(page.locator("#log-view")).toContainText(".dc I1 0.001 -0.001 -0.0005");
      await button(page, "Inspect point 5").click();
      await button(page, "Devices").click();
      await expect(rows.filter({ hasText: "F1" })).toContainText("-3 mA");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    } finally {
      await stop();
    }
  });

  test("DC sweep blocks invalid directives and discards mismatched and incomplete results", async ({ page }) => {
    const stop = await start(page);
    try {
      await openSweep(page);
      await expect(page.locator("#analysis-summary")).toContainText("Place an independent");
      await page.keyboard.press("Escape");
      await load(page);
      await openSweep(page);
      const command = page.locator("#sweep-command");
      const submit = button(page, "Run sweep");
      for (const line of [".dc V1 0 1 0", ".dc V1 0 1 -1", ".dc V1 0 1 0.3", ".dc V1 0 1 1u",
        ".dc R1 0 1 1", ".dc V1 0 1 1mA", ".dc V1 0 1 1 .op", ".shell cmd", ".dc V1 0 1 1;run"]) {
        await command.fill(line);
        await expect(submit).toBeDisabled();
      }
      await command.fill(".dc V1 0 1 0.5");
      const response = page.waitForResponse("**/ngspice/dc");
      await submit.click();
      const original = await (await response).json();
      const panel = page.locator("#results-view");
      await expect(panel.locator("tbody tr")).toHaveCount(3);
      for (const fault of ["step", "grid", "missing", "current", "bias", "digest"]) {
        const data = structuredClone(original);
        if (fault === "step") data.sweep.step *= 2;
        if (fault === "bias") data.points[1] = { ...data.points[2], value_si: 0.5 };
        if (fault === "grid") data.points[1].value_si = 0.51;
        if (fault === "missing") data.points.pop();
        if (fault === "current") data.points[2].mapping.devices[data.sweep.source_id].current_a = 0;
        if (fault === "digest") data.request_sha256 = "0".repeat(64);
        await page.route("**/ngspice/dc", route => route.fulfill({ json: data }), { times: 1 });
        await button(page, "Run").click();
        await expect(panel).toContainText("do not match this circuit");
        await expect(panel.locator("table")).toHaveCount(0);
        await expect(button(page, "Probe")).toBeDisabled();
      }
      await button(page, "Run").click();
      await expect(panel.locator("tbody tr")).toHaveCount(3);
    } finally {
      await stop();
    }
  });

  async function openTransient(page: Page) {
    await button(page, "Simulate").click();
    await page.getByRole("menuitem", { name: "Transient", exact: true }).click();
    await expect(page.locator("#tran-fields")).toBeVisible();
  }

  test("transient RC pulse agrees through both input paths and updates probes in both views", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/two-layer-rc-pulse.piespice.json");
      await expect(page.locator(".capacitor")).toHaveCount(1);
      await openTransient(page);
      await page.locator("#tran-step").fill("20 µs");
      await page.locator("#tran-stop").fill("8 ms");
      await expect(page.locator("#tran-command")).toHaveValue(".tran 0.00002 0.008");
      await page.locator("#pulse-source").selectOption({ index: 1 });
      for (const [key, value] of Object.entries({
        initial: "0 V", level: "1 V", delay: "1 ms", rise: "100 µs", fall: "100u", width: "3 ms", period: "10m",
      })) await page.locator("#pulse-" + key).fill(value);
      await expect(page.locator("#pulse-command")).toHaveValue("PULSE(0 1 0.001 0.0001 0.0001 0.003 0.01)");
      const run = async () => {
        const response = page.waitForResponse("**/ngspice/tran");
        await button(page, "Run transient").click();
        const data = await (await response).json();
        await expect(page.getByLabel("Time sample", { exact: true })).toBeVisible();
        return data;
      };
      const data = await run();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(data.points.length);
      expect(data.points.length).toBeGreaterThan(400);
      await expect(rows.nth(0).locator("td")).toHaveText(["1", "0 s", "0 V", "0 A"]);
      const index = data.points.findIndex((p: { time_s: number }) => p.time_s >= 0.002);
      await button(page, "Probe").click();
      const target = page.locator("#probe-target");
      await target.selectOption({ label: "I · V1" });
      await page.getByLabel("Time sample").selectOption({ index });
      await expect(page.locator("#probe-reading strong")).toHaveText(/^-3[78].*µA/);
      await page.locator("#probe-done").click();
      await button(page, "2D layer").click();
      await page.locator("#plan-layer").selectOption("2");
      await button(page, "Probe").click();
      await target.selectOption({ label: "I · C1" });
      await expect(page.locator("#probe-reading")).toHaveText(/^3[78].*µA 1 → 2 · ngspice/);
      await page.locator("#probe-done").click();
      await button(page, "Devices").click();
      await expect(rows.first()).toContainText("1 → 2 · ngspice");
      await button(page, "SPICE").click();
      await expect(rows.filter({ hasText: "@C1" })).toContainText("Into pin 1");
      await expect(page.locator("#unsaved")).toBeHidden();
      await button(page, "Analysis settings").click();
      await page.locator("#tran-command").fill(".tran 20u 8m");
      await page.locator("#pulse-command").fill("PULSE(0 1 1m 100u 100u 3m 10m)");
      const other = await run();
      expect(other.request_sha256).toBe(data.request_sha256);
      const deck = (job: string) => readFileSync(join("runs", job, "tran", "input.cir"), "ascii");
      expect(deck(other.job)).toBe(deck(data.job));
      expect(other.points).toEqual(data.points);
      await button(page, "Analysis settings").click();
      await page.locator("#analysis-kind").selectOption("op");
      await button(page, "Run operating point").click();
      await button(page, "Devices").click();
      await expect(rows.first().locator("td")).toHaveText(["C1", "0 V", "0 A", "1 → 2 · DC open"]);
    } finally {
      await stop();
    }
  });

  test("transient current pulse checks time settings and signed controls on a narrow screen", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/controlled-sources.piespice.json");
      await expect(page.locator(".ccvs")).toHaveCount(1);
      await page.setViewportSize({ width: 320, height: 760 });
      await openTransient(page);
      const submit = button(page, "Run transient");
      for (const line of [".tran 0 1m", ".tran -2u 1m", ".tran 1u 1m 1m", ".tran 1u 1m 0 0",
        ".tran 10n 1m", ".tran 1u 1m uic", ".tran 1u 1m 0 5u .op", ".op"]) {
        await page.locator("#tran-command").fill(line);
        await expect(submit).toBeDisabled();
      }
      await page.locator("#tran-command").fill(".TRAN 10u 2m 200u 20u");
      await expect(page.locator("#tran-max")).toHaveValue("20u");
      await page.locator("#pulse-source").selectOption({ index: 1 });
      if ((await page.locator("#pulse-help").innerText()).includes("volts")) {
        await page.locator("#pulse-source").selectOption({ index: 2 });
      }
      const pulse = page.locator("#pulse-command");
      for (const text of ["PULSE(0 1m 0 0 1u 1u 2u)", "PULSE(0 1m 0 1u 1u 2m 1m)",
        "PULSE(0 1V 0 1u 1u 1u 1m)", "PULSE(0 1m 0 1u 1u 1u 1m) .end"]) {
        await pulse.fill(text);
        await expect(submit).toBeDisabled();
      }
      await pulse.fill("PULSE(-1m 1m 0 100u 100u 200u 1m)");
      expect(await page.locator("#analysis-dialog").evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true);
      await submit.click();
      await expect(page.getByLabel("Transient device")).toBeVisible();
      await button(page, "Devices").click();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows.filter({ hasText: "F1" })).toContainText("3 mA");
      await expect(rows.filter({ hasText: "I1" })).toContainText("1 mA");
      await expect(rows.filter({ hasText: "I1" })).toContainText("ngspice");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    } finally {
      await stop();
    }
  });

  test("transient rejects incomplete, stale or invalid time records", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      await openTransient(page);
      await page.locator("#tran-command").fill(".tran 10u 1m");
      const response = page.waitForResponse("**/ngspice/tran");
      await button(page, "Run transient").click();
      const original = await (await response).json();
      const panel = page.locator("#results-view");
      await expect(page.getByLabel("Time sample")).toBeVisible();
      for (const fault of ["time", "partial", "step", "pins", "pulse"]) {
        const data = structuredClone(original);
        if (fault === "time") data.points[1].time_s = 0;
        if (fault === "partial") data.points.pop();
        if (fault === "step") data.transient.step *= 2;
        if (fault === "pulse") data.transient.pulse = {};
        if (fault === "pins") data.points[1].mapping.devices = {};
        await page.route("**/ngspice/tran", route => route.fulfill({ json: data }), { times: 1 });
        await button(page, "Run").click();
        await expect(panel).toContainText("do not match this circuit");
        await expect(panel.locator("table")).toHaveCount(0);
        await expect(button(page, "Probe")).toBeDisabled();
      }
    } finally {
      await stop();
    }
  });

  async function openAC(page: Page) {
    await button(page, "Simulate").click();
    await page.getByRole("menuitem", { name: "AC analysis", exact: true }).click();
    await expect(page.locator("#ac-fields")).toBeVisible();
  }

  test("AC analysis matches RC cutoff, both input paths and probes across projections", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/two-layer-rc-pulse.piespice.json");
      await expect(page.locator(".capacitor")).toHaveCount(1);
      await openAC(page);
      await page.locator("#ac-scale").selectOption("lin");
      await page.locator("#ac-points").fill("5");
      await page.locator("#ac-start").fill("79.57747154594767 Hz");
      await page.locator("#ac-stop").fill("238.73241463784302");
      const command = ".ac lin 5 79.57747154594767 238.73241463784302";
      await expect(page.locator("#ac-command")).toHaveValue(command);
      const run = async () => {
        const response = page.waitForResponse("**/ngspice/ac");
        await button(page, "Run AC").click();
        const data = await (await response).json();
        await expect(page.getByLabel("Frequency sample")).toBeVisible();
        return data;
      };
      const data = await run();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(5);
      await expect(rows.nth(2).locator("td")).toHaveText([
        "3", "159.154943 Hz", "707.106781 mV ∠ -45°", "70.7106781 µA ∠ 45°", "-3.0103",
      ]);
      await button(page, "Probe").click();
      const target = page.locator("#probe-target");
      await target.selectOption({ label: "I · V1" });
      await page.getByLabel("Frequency sample").selectOption({ index: 2 });
      await expect(page.locator("#probe-reading strong")).toHaveText("70.7106781 µA ∠ -135°");
      await page.locator("#probe-done").click();
      await button(page, "2D layer").click();
      await page.locator("#plan-layer").selectOption("2");
      await button(page, "Probe").click();
      await target.selectOption({ label: "V · C1.1" });
      await expect(page.locator("#probe-reading strong")).toHaveText("707.106781 mV ∠ -45°");
      await target.selectOption({ label: "V · C1.2" });
      await expect(page.locator("#probe-reading strong")).toHaveText("0 V ∠ —");
      await target.selectOption({ label: "I · C1" });
      await expect(page.locator("#probe-reading strong")).toHaveText("70.7106781 µA ∠ 45°");
      await page.locator("#probe-done").click();
      await button(page, "Devices").click();
      await expect(rows.first()).toContainText("AC sensor");
      await button(page, "SPICE").click();
      await expect(rows.filter({ hasText: "I(V.C1)" })).toContainText("Into C1.1");
      await expect(page.locator("#unsaved")).toBeHidden();
      await button(page, "Analysis settings").click();
      await page.locator("#ac-command").fill(command.toUpperCase());
      const other = await run();
      expect(other.request_sha256).toBe(data.request_sha256);
      const deck = (job: string) => readFileSync(join("runs", job, "ac", "input.cir"), "ascii");
      expect(deck(other.job)).toBe(deck(data.job));
      expect(other.points).toEqual(data.points);
      await button(page, "Analysis settings").click();
      await page.locator("#analysis-kind").selectOption("op");
      await button(page, "Run operating point").click();
      await button(page, "Devices").click();
      await expect(rows.first().locator("td")).toHaveText(["C1", "0 V", "0 A", "1 → 2 · DC open"]);
    } finally {
      await stop();
    }
  });

  test("AC analysis phased current drive and octaves work on a narrow screen", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles("examples/controlled-sources.piespice.json");
      await expect(page.locator(".ccvs")).toHaveCount(1);
      await page.setViewportSize({ width: 320, height: 760 });
      await openAC(page);
      const source = page.locator("#ac-source option").filter({ hasText: "I1" });
      await page.locator("#ac-source").selectOption((await source.getAttribute("value"))!);
      await page.locator("#ac-magnitude").fill("2 mA");
      await page.locator("#ac-phase").fill("-30°");
      await page.locator("#ac-command").fill(".ac oct 2 100 400");
      await expect(page.locator("#analysis-summary")).toContainText("5 frequencies");
      expect(await page.locator("#analysis-dialog").evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true);
      await button(page, "Run AC").click();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows).toHaveCount(5);
      await expect(page.locator("#results-view")).not.toContainText("Gain (dB)");
      await button(page, "Devices").click();
      await expect(rows.filter({ hasText: "F1" })).toContainText("6 mA ∠ -30°");
      await expect(rows.filter({ hasText: "H1" })).toContainText("8 V ∠ -30°");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    } finally {
      await stop();
    }
  });

  test("AC analysis rejects invalid settings and corrupted complex responses", async ({ page }) => {
    const stop = await start(page);
    try {
      await openAC(page);
      const submit = button(page, "Run AC");
      await expect(submit).toBeDisabled();
      await page.keyboard.press("Escape");
      await load(page);
      await openAC(page);
      const input = page.locator("#ac-command");
      for (const line of [".ac dec 10 0 1k", ".ac lin 1 1 3", ".ac oct 2.5 1 2",
        ".ac dec 4096 1 1Meg", ".ac foo 10 1 10", ".ac lin 3 1 2 .end", ".ac lin 5 1 1MHz", ".op"]) {
        await input.fill(line);
        await expect(submit).toBeDisabled();
      }
      await input.fill(".ac dec 1 1k 1Meg");
      await expect(page.locator("#analysis-summary")).toContainText("4 frequencies");
      await page.locator("#ac-phase").fill("361");
      await expect(submit).toBeDisabled();
      await page.locator("#ac-phase").fill("0");
      await page.locator("#ac-magnitude").fill("0");
      await expect(submit).toBeDisabled();
      await page.locator("#ac-magnitude").fill("1 V");
      const response = page.waitForResponse("**/ngspice/ac");
      await submit.click();
      const original = await (await response).json();
      const panel = page.locator("#results-view");
      await expect(panel.locator("tbody tr")).toHaveCount(4);
      for (const fault of ["frequency", "phase", "partial", "source", "pins", "imaginary"]) {
        const data = structuredClone(original);
        if (fault === "frequency") data.points[1].frequency_hz *= 1.1;
        if (fault === "phase") data.ac.phase_deg = 30;
        if (fault === "partial") data.points.pop();
        if (fault === "source") data.points[2].real = data.points[2].imag;
        if (fault === "pins") data.points[1].imag.mapping.devices = {};
        if (fault === "imaginary") delete data.points[0].imag;
        await page.route("**/ngspice/ac", route => route.fulfill({ json: data }), { times: 1 });
        await button(page, "Run").click();
        await expect(panel).toContainText("do not match this circuit");
        await expect(panel.locator("table")).toHaveCount(0);
        await expect(button(page, "Probe")).toBeDisabled();
      }
    } finally {
      await stop();
    }
  });

  async function plotRC(page: Page) {
    await page.locator("#open-project").setInputFiles("examples/two-layer-rc-pulse.piespice.json");
    await expect(page.locator(".capacitor")).toHaveCount(1);
  }
  const quantity = (page: Page) => page.getByLabel("Waveform quantity");
  const chart = (page: Page) => page.getByRole("slider", { name: "Waveform cursor" });
  const legend = (page: Page) => page.locator(".wave-legend");

  test("Waveforms use every native time coordinate and share the sample with probes and tables", async ({ page }) => {
    const stop = await start(page);
    try {
      await plotRC(page);
      await openTransient(page);
      await page.locator("#tran-command").fill(".tran 20u 8m");
      await page.locator("#pulse-source").selectOption({ index: 1 });
      await page.locator("#pulse-command").fill("PULSE(0 1 1m 100u 100u 3m 10m)");
      let jobs = 0;
      page.on("request", req => { if (req.url().includes("/ngspice/")) jobs++; });
      const response = page.waitForResponse("**/ngspice/tran");
      await button(page, "Run transient").click();
      const data = await (await response).json();
      await button(page, "Waveforms").click();
      await page.getByLabel("Compare trace").selectOption({ label: "V1 · voltage" });
      await expect(legend(page)).toContainText("V(C1) 0 V");
      await expect(legend(page)).toContainText("V(V1) 0 V");
      await expect(chart(page).locator(".wave-series path")).toHaveCount(2);
      const geometry = await chart(page).evaluate(svg => {
        const path = svg.querySelector(".series-0 path")!.getAttribute("d")!;
        const coords = path.slice(1).split("L").map(v => v.split(" ").map(Number));
        const grid = svg.querySelector("rect")!;
        const tick = (value: string) => {
          const label = Array.from(svg.querySelectorAll("text")).find(t => t.textContent === value)!;
          return Number(label.previousElementSibling!.getAttribute("y1"));
        };
        return { coords, zero: tick("0 V"), one: tick("1 V"),
          x: Number(grid.getAttribute("x")), w: Number(grid.getAttribute("width")) };
      });
      expect(geometry.coords).toHaveLength(data.points.length);
      const maxError = Math.max(...geometry.coords.map(([x], i) =>
        Math.abs((x - geometry.x) / geometry.w - data.points[i].time_s / 0.008)));
      expect(maxError).toBeLessThan(1e-10);
      const capacitor = data.points[0].mapping.devices;
      const id = await page.getByLabel("Primary trace").inputValue();
      expect(capacitor[id].voltage_v).toBe(0);
      const voltageError = Math.max(...geometry.coords.map(([, y], i) =>
        Math.abs((y - geometry.zero) / (geometry.one - geometry.zero) - data.points[i].mapping.devices[id].voltage_v)));
      expect(voltageError).toBeLessThan(1e-10);
      await button(page, "Set reference").click();
      await button(page, "2D layer").click();
      await page.locator("#plan-layer").selectOption("2");
      await button(page, "Probe").click();
      await page.locator("#probe-target").selectOption({ label: "V · C1.1" });
      const index = data.points.findIndex((p: { time_s: number }) => p.time_s >= 0.002);
      await page.getByLabel("Time sample", { exact: true }).selectOption({ index });
      const reading = await page.locator("#probe-reading strong").innerText();
      expect(reading).toMatch(/^6\d\d.*mV$/);
      await expect(legend(page).locator(".series-0")).toHaveText("V(C1) " + reading + " · Δ " + reading);
      await expect(chart(page)).toHaveAttribute("aria-valuenow", String(index + 1));
      await button(page, "Zoom in waveform").click();
      await expect(button(page, "Fit waveform")).toBeEnabled();
      await button(page, "Expand waveforms").click();
      await expect(page.getByRole("dialog", { name: "Expanded waveforms" })).toBeVisible();
      await chart(page).press("End");
      await expect(chart(page)).toHaveAttribute("aria-valuenow", String(data.points.length));
      await page.keyboard.press("Escape");
      await expect(button(page, "Expand waveforms")).toBeVisible();
      await button(page, "Fit waveform").click();
      await button(page, "Clear reference").click();
      await expect(legend(page)).not.toContainText("Δ");
      await button(page, "Time").click();
      await expect(button(page, "Inspect point " + data.points.length)).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#results-view tbody tr").last().locator("td").nth(2))
        .toHaveText(await page.locator("#probe-reading strong").innerText());
      await page.locator("#probe-done").click();
      await expect(page.locator("#unsaved")).toBeHidden();
      expect(jobs).toBe(1);
    } finally {
      await stop();
    }
  });

  test("Waveforms inspect signed DC currents, ground-referenced nodes, drag and stale clearing", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      await button(page, "Run").click();
      await expect(page.locator("#results-view tbody tr")).toHaveCount(3);
      await expect(button(page, "Waveforms")).toHaveCount(0);
      await openSweep(page);
      await page.locator("#sweep-command").fill(".dc V1 0.2 -0.2 -0.1");
      await button(page, "Run sweep").click();
      await button(page, "Waveforms").click();
      await quantity(page).selectOption("i");
      await expect(legend(page)).toHaveText("I(V1) -5 µA");
      await button(page, "Set reference").click();
      const plot = chart(page);
      await plot.scrollIntoViewIfNeeded();
      const box = (await plot.locator(".wave-grid rect").boundingBox())!;
      await page.mouse.move(box.x, box.y + 8);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width, box.y + 12, { steps: 5 });
      await page.mouse.up();
      await expect(legend(page)).toContainText("I(V1) 5 µA · Δ 10 µA");
      await expect(legend(page)).toContainText("From #1 · Δ -400 mV");
      await plot.press("ArrowLeft");
      await expect(plot).toHaveAttribute("aria-valuenow", "4");
      await button(page, "Clear reference").click();
      await quantity(page).selectOption("v");
      const node = page.getByLabel("Primary trace").locator("option").filter({ hasText: "R2.1" });
      await page.getByLabel("Primary trace").selectOption((await node.getAttribute("value"))!);
      await expect(legend(page)).toHaveText(/V\(N\d+\)\s+-75 mV/);
      await button(page, "Devices").click();
      await expect(page.locator("#results-view tbody tr").nth(1)).toContainText("-75 mV");
      await button(page, "Waveforms").click();
      await expect(plot).toHaveAttribute("aria-valuenow", "4");
      await editSource(page);
      await expect(page.locator("#results-view")).toContainText("Circuit changed");
      await expect(page.locator(".wave-host")).toHaveCount(0);
      await expect(button(page, "Probe")).toBeDisabled();
    } finally {
      await stop();
    }
  });

  test("Waveforms check logarithmic spacing, RC gain and phase, single samples and failed retries", async ({ page }) => {
    const stop = await start(page);
    try {
      await plotRC(page);
      await openAC(page);
      await page.locator("#ac-command").fill(".ac dec 1 1 10k");
      await page.locator("#ac-phase").fill("-150");
      await button(page, "Run AC").click();
      await button(page, "Waveforms").click();
      const plot = chart(page);
      const dots = plot.locator(".wave-series circle");
      await expect(dots).toHaveCount(5);
      const x = await dots.evaluateAll(items => items.map(dot => Number(dot.getAttribute("cx"))));
      for (let i = 1; i < x.length; i++) expect(x[i] - x[i-1]).toBeCloseTo((x[4] - x[0]) / 4, 7);
      await expect(plot).toContainText("10 kHz");
      await quantity(page).selectOption("v-phase");
      // Crossing −180° must begin a new path segment.
      await expect(plot.locator(".wave-series path")).toHaveAttribute("d", /^M.+M/);
      await button(page, "Analysis settings").click();
      await page.locator("#ac-phase").fill("0");
      await page.locator("#ac-command").fill(".ac lin 1 159.15494309189535 159.15494309189535");
      await button(page, "Run AC").click();
      await button(page, "Waveforms").click();
      await expect(dots).toHaveCount(1);
      await expect(button(page, "Zoom in waveform")).toBeDisabled();
      await expect(legend(page)).toHaveText("V(C1) 707.106781 mV");
      await quantity(page).selectOption("gain");
      await expect(legend(page)).toHaveText("V(C1) -3.0103 dB");
      await quantity(page).selectOption("v-phase");
      await expect(legend(page)).toHaveText("V(C1) -45°");
      await quantity(page).selectOption("i-phase");
      await expect(legend(page)).toHaveText("I(C1) 45°");
      await page.route("**/ngspice/ac", route => route.fulfill({ status: 422 }));
      await button(page, "Run").click();
      await expect(page.locator("#results-view")).toHaveAttribute("data-state", "error");
      await expect(page.locator(".wave-host")).toHaveCount(0);
    } finally {
      await stop();
    }
  });

  test.describe("Waveforms on touch screens", () => {
    test.use({ hasTouch: true, viewport: { width: 320, height: 760 } });
    test("current drive, undefined phase, octave spacing and tap selection", async ({ page }) => {
      const stop = await start(page);
      try {
        await page.locator("#open-project").setInputFiles("examples/controlled-sources.piespice.json");
        await expect(page.locator(".ccvs")).toHaveCount(1);
        await openAC(page);
        const source = page.locator("#ac-source option").filter({ hasText: "I1" });
        await page.locator("#ac-source").selectOption((await source.getAttribute("value"))!);
        await page.locator("#ac-command").fill(".ac oct 1 100 1600");
        await button(page, "Run AC").click();
        await button(page, "Waveforms").click();
        await expect(quantity(page).locator("option[value=gain]")).toHaveCount(0);
        await page.getByLabel("Primary trace").selectOption({ label: "V1 · voltage" });
        await quantity(page).selectOption("v-phase");
        await expect(legend(page)).toContainText("V(V1) —");
        await expect(chart(page)).toContainText("Phase undefined at zero");
        await expect(chart(page).locator(".wave-series path")).toHaveAttribute("d", "");
        await quantity(page).selectOption("i");
        await page.getByLabel("Compare trace").selectOption({ label: "F1 · current" });
        const bounds = (await chart(page).locator(".wave-grid rect").boundingBox())!;
        await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + 8);
        await expect(chart(page)).toHaveAttribute("aria-valuenow", "3");
        await expect(chart(page)).toHaveAttribute("aria-valuetext", /^400 Hz/);
        await button(page, "Expand waveforms").click();
        await expect(page.locator(".wave-dialog")).toBeVisible();
        expect(await page.locator(".wave-dialog").evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
        await button(page, "Close expanded waveforms").click();
        await expect(page.locator(".wave-dialog")).toBeHidden();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      } finally {
        await stop();
      }
    });
  });

  for (const analysis of ["op", "dc", "tran", "ac"]) {
    test("edits during an actual solver request discard its late response · ." + analysis, async ({ page }) => {
      const stop = await start(page);
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      try {
        await load(page);
        await page.route("**/ngspice/" + analysis, async route => {
          const response = await route.fetch();
          await gate;
          await route.fulfill({ response });
        });
        if (analysis === "ac") {
          await openAC(page);
          await button(page, "Run AC").click();
        } else if (analysis === "tran") {
          await openTransient(page);
          await page.locator("#tran-command").fill(".tran 10u 1m");
          await button(page, "Run transient").click();
        } else if (analysis === "dc") {
          await openSweep(page);
          await page.locator("#sweep-command").fill(".dc V1 0 1 0.1");
          await button(page, "Run sweep").click();
        } else await button(page, "Run").click();
        await expect(button(page, "Run")).toBeDisabled();
        await expect(button(page, "Check ngspice")).toBeDisabled();
        await editSource(page);
        release();
        await expect(button(page, "Run")).toBeEnabled();
        await expect(page.locator("#results-view")).toContainText("Circuit changed");
        await expect(page.locator("#results-view table")).toHaveCount(0);
        await expect(button(page, "Probe")).toBeDisabled();
        await expect(page.locator("#log-view")).toContainText("Discarded");
      } finally {
        release();
        await stop();
      }
    });
  }

  test("missing executable never produces an operating point", async ({ page }) => {
    const stop = await start(page, true);
    try {
      await load(page);
      await button(page, "Run").click();
      await expect(page.locator("#results-view")).toContainText("NGSPICE");
      await expect(page.locator("#log-view")).toContainText("discovery · missing_solver");
      await expect(button(page, "Probe")).toBeDisabled();
      await expect(button(page, "Run again")).toBeEnabled();
      await expect(page.locator("#results-view table")).toHaveCount(0);
      await expect(button(page, "Run")).toBeEnabled();
    } finally {
      await stop();
    }
  });

  test("singular warning clears probes, locates the reported net and permits a fresh run", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      const response = page.waitForResponse("**/ngspice/op");
      await button(page, "Run").click();
      const { job, revision, analysis, version, request_sha256, warnings } = await (await response).json();
      await button(page, "Probe").click();
      await page.locator("#probe-target").selectOption({ label: "I · V1" });
      await expect(page.locator("#probe-reading strong")).toHaveText("-5 µA");
      const failure = {
        job: "op-fixture", revision, analysis, version, request_sha256, warnings, passed: false,
        failure: { code: "singular_matrix", stage: "dc", exit_code: 0, target: "N2" },
        message: "ngspice reported a singular matrix at N2. Check DC paths to ground.",
      };
      await page.route("**/ngspice/op", route => route.fulfill({ json: failure }), { times: 1 });
      await button(page, "Run").click();
      const panel = page.locator("#results-view");
      await expect(panel).toContainText("Singular matrix · Readings withheld");
      await expect(panel.locator("table")).toHaveCount(0);
      await expect(button(page, "Probe")).toBeDisabled();
      await expect(page.locator("#probe-reading")).toBeEmpty();
      await expect(page.locator("#log-view")).toContainText("singular_matrix · Process exit 0");
      await expect(page.locator("#log-view")).toContainText(revision);
      await button(page, "Locate L2 · R1.2").click();
      await expect(page.locator("#object-list")).toHaveValue("R1");
      await expect(page.locator("#net-members")).toContainText("R2.1");
      await expect(button(page, "Undo")).toBeDisabled();
      await button(page, "Review checks").click();
      await expect(page.locator("#checks-view")).toBeVisible();
      await page.locator("#results").click();
      await button(page, "Inspect netlist").click();
      await expect(page.locator("#netlist-view")).toBeVisible();
      await page.locator("#results").click();
      const retry = page.waitForResponse("**/ngspice/op");
      await button(page, "Run again").click();
      const fresh = await (await retry).json();
      expect(fresh.job).not.toBe(job);
      expect(fresh.request_sha256).toBe(request_sha256);
      await expect(panel.locator("table")).toContainText("150 mV");
      await expect(button(page, "Probe")).toBeEnabled();
      await expect(panel.locator(".dc-actions")).toHaveCount(0);
    } finally {
      await stop();
    }
  });

  test("failure navigation expires on edit and rejects a replay or malformed report", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      const response = page.waitForResponse("**/ngspice/op");
      await button(page, "Run").click();
      const { job, revision, analysis, version, request_sha256, warnings } = await (await response).json();
      await expect(button(page, "Probe")).toBeEnabled();
      const panel = page.locator("#results-view");
      const failure = {
        job, revision, analysis, version, request_sha256, warnings, passed: false,
        failure: { code: "convergence", stage: "dc", exit_code: 1, target: null },
        message: "Check component values and units.",
      };
      await page.route("**/ngspice/op", route => route.fulfill({ json: failure }), { times: 2 });
      await button(page, "Run").click();
      await expect(panel).toContainText("DC convergence problem");
      await expect(panel).toContainText("Check component values");
      await page.setViewportSize({ width: 320, height: 760 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      await page.setViewportSize({ width: 1280, height: 800 });
      await editSource(page);
      await expect(panel).toContainText("Circuit changed");
      await expect(panel.locator(".dc-actions")).toHaveCount(0);
      await button(page, "Run").click();
      await expect(panel).toContainText("Unverified solver response");
      await expect(panel).not.toContainText("convergence");
      await page.route("**/ngspice/op", route => route.fulfill({ body: "{invalid" }), { times: 1 });
      await button(page, "Run").click();
      await expect(button(page, "Run")).toBeEnabled();
      await expect(panel).toContainText("Unverified solver response");
      await expect(button(page, "Probe")).toBeDisabled();
      await expect(panel.locator("table")).toHaveCount(0);
      await button(page, "Run").click();
      await expect(panel.locator("table")).toContainText("-300 mV");
    } finally {
      await stop();
    }
  });

  test("device readings follow UUIDs when a rename changes SPICE node numbers", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      const request = page.waitForRequest("**/ngspice/op");
      await button(page, "Run").click();
      const circuit = (await request).postDataJSON();
      const id = circuit.components.find((p: { reference: string }) => p.reference === "R1").id;
      const upper = page.locator('[data-component-id="' + id + '"]');
      await button(page, "Devices").click();
      await expect(upper).toHaveText("R150 mV5 µA1 → 2 · Ohm’s law");
      await page.locator("#layer-list").getByText("Layer 2").click();
      await page.locator("#object-list").selectOption("R1");
      await page.locator("#grid").press("e");
      await page.locator("#component-name").fill("R_Z");
      await button(page, "Apply changes").click();
      await expect(upper).toHaveCount(0);
      await button(page, "Run").click();
      const rows = page.locator("#results-view tbody tr");
      await expect(rows.first()).toHaveText("V(N1)150 mVGround (0)R2.1 · R_Z.2");
      await button(page, "Devices").click();
      await expect(upper).toHaveText("R_Z50 mV5 µA1 → 2 · Ohm’s law");
      await expect(rows.nth(1)).toHaveAttribute("data-component-id", id);
      await button(page, "SPICE").click();
      await expect(rows.nth(1)).toContainText("200 mV");
      await button(page, "Probe").click();
      await page.locator("#probe-target").selectOption({ label: "V · R_Z.2" });
      await expect(page.locator("#probe-reading")).toHaveText("150 mV V(N1) · vs ground");
    } finally {
      await stop();
    }
  });

  test("mismatched returned identities and replayed results never reach either table", async ({ page }) => {
    const stop = await start(page);
    try {
      await load(page);
      const response = page.waitForResponse("**/ngspice/op");
      await button(page, "Run").click();
      const original = await (await response).json();
      const panel = page.locator("#results-view");
      await expect(panel.locator("table")).toBeVisible();
      const first = Object.keys(original.mapping.devices)[0];
      const pin = original.mapping.devices[first].terminal_ids[0];
      for (const fault of ["revision", "terminal", "voltage", "current", "conflict", "replay"]) {
        const data = structuredClone(original);
        if (fault === "revision") data.mapping.revision = "0".repeat(64);
        if (fault === "terminal") data.mapping.devices[first].terminal_ids.reverse();
        if (fault === "voltage") delete data.mapping.voltage_by_id[pin];
        if (fault === "current") data.mapping.devices[first].current_a = 2;
        if (fault === "conflict") data.failure = { code: "timeout" };
        if (fault === "replay") await editSource(page);
        await page.route("**/ngspice/op", route => route.fulfill({ json: data }), { times: 1 });
        await button(page, "Run").click();
        await expect(button(page, "Run")).toBeEnabled();
        await expect(panel).toContainText("do not match this circuit");
        await expect(button(page, "Probe")).toBeDisabled();
        await expect(page.locator("#probe-reading")).toBeEmpty();
        await expect(panel.locator("table")).toHaveCount(0);
      }
    } finally {
      await stop();
    }
  });
});
