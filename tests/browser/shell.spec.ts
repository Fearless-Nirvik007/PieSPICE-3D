import { expect, test } from "@playwright/test";
import { pathToFileURL } from "node:url";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;

test("standalone workspace loads offline with empty panels and no active circuit tools", async ({ page }) => {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => requests.push(request.url()));
  await page.goto(app);
  await expect(page.getByRole("group", { name: "3D reference grid" })).toBeVisible();
  for (const name of ["Explorer", "Inspector"]) {
    await expect(page.getByRole("complementary", { name })).toBeVisible();
  }
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
  await expect(page.getByRole("button", { name: "Add layer" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "2D layer" })).toBeEnabled();
  for (const name of ["Run", "Wire", "Analysis settings"]) {
    await expect(page.getByRole("button", { name, exact: true }).first()).toBeDisabled();
  }
  await expect(page.getByText(/divider|revision|µA|kΩ|VIA1/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Workspace guide" }).click();
  await expect(page.getByRole("dialog")).toContainText(".param");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(requests).toEqual([app]);
});

test("keyboard menus, unavailable commands and dialogs return focus", async ({ page }) => {
  await page.goto(app);
  const file = page.getByRole("button", { name: "File" });
  await file.press("ArrowDown");
  const first = page.getByRole("menuitem", { name: "New project" });
  await expect(first).toBeFocused();
  await expect(first).toBeEnabled();
  await page.keyboard.press("End");
  const unavailable = page.getByRole("menuitem", { name: "Export netlist" });
  await expect(unavailable).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(unavailable).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("menu", { name: "Help" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Help" })).toBeFocused();
  await page.keyboard.press("?");
  await page.getByRole("button", { name: "Close" }).click();
  await file.click();
  await page.keyboard.press("Escape");
  await expect(file).toBeFocused();
});

test("panel preferences survive reload, focus mode is temporary and reset recovers all panels", async ({ page }) => {
  await page.goto(app);
  const explorer = page.getByRole("button", { name: "Explorer" });
  const inspector = page.getByRole("button", { name: "Inspector" });
  await explorer.click();
  await page.reload();
  await expect(explorer).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Shift+f");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.getByRole("tablist")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(inspector).toHaveAttribute("aria-pressed", "true");
  await expect(explorer).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Reset layout" }).click();
  await expect(page.getByRole("complementary")).toHaveCount(2);
  await expect(page.getByRole("tablist")).toBeVisible();
});

test("the netlist can reopen hidden output and tabs work without a mouse", async ({ page }) => {
  await page.goto(app);
  await page.getByRole("button", { name: "Output" }).click();
  await expect(page.getByRole("tablist")).toBeHidden();
  await page.getByRole("button", { name: "View netlist" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("No netlist generated");
  await expect(page.getByRole("tab", { name: "Netlist" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tabpanel")).toHaveText("No solver messages");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tabpanel")).toContainText("No devices");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
});

test("blocked preference storage does not prevent layout changes", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("Blocked"); } });
  });
  await page.goto(app);
  await page.getByRole("button", { name: "Inspector" }).click();
  await expect(page.locator("#notice")).toContainText("session only");
  await expect(page.getByRole("complementary", { name: "Inspector" })).toBeHidden();
});

test("layout fits narrow and desktop windows with reachable menus", async ({ page }) => {
  await page.goto(app);
  for (const width of [320, 390, 671, 780, 961, 1024, 1366, 1440]) {
    await page.setViewportSize({ width, height: 768 });
    await page.getByRole("button", { name: "Help" }).click();
    const menu = await page.getByRole("menu").boundingBox();
    expect(menu!.x).toBeGreaterThanOrEqual(0);
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width >= 1366) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(768);
    }
  }
});
