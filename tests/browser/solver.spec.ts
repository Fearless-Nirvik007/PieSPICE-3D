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
      await expect(button(page, "Run")).toBeDisabled();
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
});
