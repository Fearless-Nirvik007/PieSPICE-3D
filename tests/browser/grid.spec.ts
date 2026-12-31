import { expect, test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { gridProjection } from "../../editor/coordinates";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;

test("reference orientation, scale and symmetric rounding", () => {
  // At 30 pixels/unit, screen right is (4/5, 3/5, 0) and screen down
  // is (3/10, -4/10, -sqrt(3)/2) for the fixed 30-degree elevation.
  const { project, inspect } = gridProjection(892, 480);
  for (const [x, y, z, u, v] of [
    [0, 0, 0, 446, 240],
    [1, 0, 0, 470, 249],
    [0, 1, 0, 464, 228],
    [0, 0, 1, 446, 240 - 15 * Math.sqrt(3)],
    [-10, 10, 0, 386, 30],
  ]) {
    expect(project(x, y, z).x).toBeCloseTo(u, 8);
    expect(project(x, y, z).y).toBeCloseTo(v, 8);
  }
  expect(inspect(458, 244.5)).toEqual({ x: 1, y: 0, z: 0 });
  expect(inspect(434, 235.5)).toEqual({ x: -1, y: 0, z: 0 });
  expect(inspect(698, 334.5)).toEqual({ x: 10, y: 0, z: 0 });
  expect(inspect(710, 339)).toBeNull();
  expect(inspect(0, 0)).toBeNull();
});

test("every intersection round trips across aspect ratios", () => {
  for (const [width, height] of [[320, 215], [936.5, 504.25], [1920, 720]]) {
    const { project, inspect } = gridProjection(width, height);
    const mismatches = [];
    for (let x = -10; x <= 10; x++) {
      for (let y = -10; y <= 10; y++) {
        const p = project(x, y);
        const hit = inspect(p.x, p.y);
        if (p.x < 0 || p.x > width || p.y < 0 || p.y > height ||
            !hit || hit.x !== x || hit.y !== y || hit.z !== 0) {
          mismatches.push({ x, y, p, hit });
        }
      }
    }
    expect(mismatches).toEqual([]);
  }
});

async function cursor(page: Page, x: number, y: number) {
  await expect(page.locator("#coordinates b")).toHaveText([String(x), String(y), "0"]);
}

test("grid cursor, bounds, visibility and reset remain independent of simulation", async ({ page }) => {
  await page.goto(app);
  const grid = page.getByRole("group", { name: "3D reference grid" });
  await expect(grid.locator(".axis-name")).toHaveText(["X", "Y", "Z"]);
  await expect(grid.locator(".major")).toHaveCount(2);
  await expect(grid.locator(".minor")).toHaveCount(16);
  await cursor(page, 0, 0);
  await grid.press("Shift+ArrowRight");
  await grid.press("ArrowDown");
  await cursor(page, 5, -1);
  for (let i = 0; i < 3; i++) {
    await grid.press("Shift+ArrowRight");
    await grid.press("Shift+ArrowDown");
  }
  await cursor(page, 10, -10);
  await grid.press("Home");
  await cursor(page, 0, 0);
  await grid.press("ArrowLeft");
  await grid.press("ArrowUp");
  const toggle = page.getByRole("button", { name: "Grid lines" });
  await toggle.click();
  await cursor(page, -1, 1);
  await expect(grid.locator(".minor").first()).toBeHidden();
  await expect(grid.locator(".axis").first()).toBeVisible();
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Reset layout" }).click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(grid.locator(".minor").first()).toBeVisible();
  await cursor(page, 0, 0);
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
});

test("pointer and touch agree with displayed corners after resizing and focus mode", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, deviceScaleFactor: 2, offline: true });
  await page.goto(app);
  const grid = page.locator("#grid");
  for (const width of [1366, 320, 960]) {
    await page.setViewportSize({ width, height: 768 });
    await page.getByRole("button", { name: "Focus mode" }).click();
    await expect.poll(() => grid.evaluate(node => {
      const box = node.getBoundingClientRect();
      const zero = node.querySelector("circle.zero");
      return !!zero && Math.abs(Number(zero.getAttribute("cx")) - box.width / 2) < 0.01 &&
        Math.abs(Number(zero.getAttribute("cy")) - box.height / 2) < 0.01;
    })).toBe(true);
    const corners = await grid.locator(".plane").evaluate((node: SVGPolygonElement) =>
      Array.from(node.points, p => ({ x: p.x, y: p.y })));
    await grid.hover({ position: corners[0] });
    await cursor(page, -10, -10);
    await grid.tap({ position: corners[2] });
    await cursor(page, 10, 10);
    await page.getByRole("button", { name: "Return to origin" }).click();
    await cursor(page, 0, 0);
    await expect(grid).toBeFocused();
  }
  await page.close();
});
