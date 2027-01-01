import { expect, test, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("standalone HTML explains startup without connecting to a service", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  const url = pathToFileURL("dist/PieSPICE-3D.html").href;
  await page.goto(url);
  await button(page, "Check ngspice").click();
  await expect(page.locator("#log-view")).toContainText("Start-PieSPICE.cmd");
  await expect(button(page, "Run")).toBeDisabled();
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

  test("edits during an actual solver request discard its late response", async ({ page }) => {
    const stop = await start(page);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    try {
      await load(page);
      await page.route("**/ngspice/op", async route => {
        const response = await route.fetch();
        await gate;
        await route.fulfill({ response });
      });
      await button(page, "Run").click();
      await expect(button(page, "Run")).toBeDisabled();
      await expect(button(page, "Check ngspice")).toBeDisabled();
      await editSource(page);
      release();
      await expect(button(page, "Run")).toBeEnabled();
      await expect(page.locator("#results-view")).toContainText("Circuit changed");
      await expect(page.locator("#results-view table")).toHaveCount(0);
      await expect(page.locator("#log-view")).toContainText("Discarded");
    } finally {
      release();
      await stop();
    }
  });

  test("missing executable never produces an operating point", async ({ page }) => {
    const stop = await start(page, true);
    try {
      await load(page);
      await button(page, "Run").click();
      await expect(page.locator("#results-view")).toContainText("NGSPICE");
      await expect(page.locator("#results-view table")).toHaveCount(0);
      await expect(button(page, "Run")).toBeEnabled();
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
      for (const fault of ["revision", "terminal", "voltage", "current", "replay"]) {
        const data = structuredClone(original);
        if (fault === "revision") data.mapping.revision = "0".repeat(64);
        if (fault === "terminal") data.mapping.devices[first].terminal_ids.reverse();
        if (fault === "voltage") delete data.mapping.voltage_by_id[pin];
        if (fault === "current") data.mapping.devices[first].current_a = 2;
        if (fault === "replay") await editSource(page);
        await page.route("**/ngspice/op", route => route.fulfill({ json: data }), { times: 1 });
        await button(page, "Run").click();
        await expect(button(page, "Run")).toBeEnabled();
        await expect(panel).toContainText("do not match this circuit");
        await expect(panel.locator("table")).toHaveCount(0);
      }
    } finally {
      await stop();
    }
  });
});
