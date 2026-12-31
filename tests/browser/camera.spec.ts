import { expect, test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { gridProjection, presets, viewFor, zoomAt, type Preset } from "../../editor/coordinates";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;

test("standard views project right and up correctly and fit every corner", () => {
  const directions: [Preset, [number, number, number], [number, number, number]][] = [
    ["Top", [1, 0, 0], [0, 1, 0]],
    ["Bottom", [1, 0, 0], [0, -1, 0]],
    ["Front", [1, 0, 0], [0, 0, 1]],
    ["Back", [-1, 0, 0], [0, 0, 1]],
    ["Right", [0, 1, 0], [0, 0, 1]],
    ["Left", [0, -1, 0], [0, 0, 1]],
  ];
  for (const [name, right, up] of directions) {
    const { project, scale, inspect } = gridProjection(800, 500, viewFor(name));
    expect(project(...right).x).toBeCloseTo(400 + scale);
    expect(project(...right).y).toBeCloseTo(250);
    expect(project(...up).x).toBeCloseTo(400);
    expect(project(...up).y).toBeCloseTo(250 - scale);
    if (up[2]) expect(inspect(400, 250)).toBeNull();
  }
  for (const name of Object.keys(presets) as Preset[]) {
    for (const [width, height] of [[300, 215], [900, 365], [650, 900]]) {
      const { project } = gridProjection(width, height, viewFor(name));
      for (const p of [project(10, 10), project(-10, 10), project(10, -10), project(-10, -10),
        project(0, 0, 8), project(12, 0), project(0, 12)]) {
        expect(Math.abs(p.x - width / 2)).toBeLessThan(width / 2 - 25);
        expect(Math.abs(p.y - height / 2)).toBeLessThan(height / 2 - 29);
      }
    }
  }
});

test("orbit and pointer-anchored zoom preserve coordinate lookup above and below XY", () => {
  for (const elevation of [-90, -37, -3, 6, 45, 90]) {
    const view = { ...viewFor(), azimuth: -128, elevation, panX: 0.08, panY: -0.1 };
    const { project } = gridProjection(800, 600, view);
    const point = project(-3, 4);
    for (const factor of [2, 20, 0.001]) {
      zoomAt(view, factor, point.x / 800 - 0.5, point.y / 600 - 0.5);
      if (factor === 20) expect(view.zoom).toBe(8);
      const changed = gridProjection(800, 600, view);
      expect(changed.project(-3, 4).x).toBeCloseTo(point.x, 7);
      expect(changed.project(-3, 4).y).toBeCloseTo(point.y, 7);
      expect(changed.inspect(point.x, point.y)).toEqual({ x: -3, y: 4, z: 0 });
    }
    expect(view.zoom).toBe(0.25);
  }
});

async function center(page: Page) {
  const rect = (await page.locator("#grid").boundingBox())!;
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

async function offset(page: Page) {
  return page.locator("#projection").evaluate(svg => {
    const circle = svg.querySelector(".zero")!;
    const box = svg.getBoundingClientRect();
    // Signed zero identifies the same pixel on either side of the midpoint.
    const pixel = (value: number) => Math.round(value) + 0;
    return [pixel(Number(circle.getAttribute("cx")) - box.width / 2),
      pixel(Number(circle.getAttribute("cy")) - box.height / 2)];
  });
}

test("mouse orbit, pan, wheel, Fit and Reset Camera operate independently", async ({ page }) => {
  await page.goto(app);
  const selector = page.getByRole("combobox", { name: "Standard views" });
  const plane = page.locator(".plane");
  const original = await plane.getAttribute("points");
  const { x, y } = await center(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 70, y + 15, { steps: 5 });
  await page.mouse.up();
  await expect(selector).toHaveValue("Custom");
  await expect(plane).not.toHaveAttribute("points", original!);
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(x + 150, y - 5);
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect.poll(() => offset(page)).toEqual([80, -20]);
  await page.mouse.wheel(0, -100);
  await expect(page.locator("#zoom-level")).toHaveText("122%");
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(selector).toHaveValue("Custom");
  await expect.poll(() => offset(page)).toEqual([0, 0]);
  await expect(page.locator("#zoom-level")).toHaveText("100%");
  await page.getByRole("button", { name: "Reset camera" }).click();
  await expect(selector).toHaveValue("Default");
  await expect(plane).toHaveAttribute("points", original!);
});

test("edge views prevent ambiguous hits and keyboard navigation preserves the grid cursor", async ({ page }) => {
  await page.goto(app);
  const grid = page.locator("#grid");
  const selector = page.locator("#camera-view");
  const readout = page.locator("#coordinates b");
  await grid.press("Shift+ArrowRight");
  await selector.selectOption("Front");
  await expect(page.locator("#grid-help")).toContainText("edge-on");
  await grid.click();
  await expect(readout).toHaveText(["5", "0", "0"]);
  await selector.selectOption("Top");
  await expect(grid.locator(".axis-name")).toHaveText(["X", "Y"]);
  await grid.press("s");
  await grid.press("Shift+d");
  await grid.press("=");
  await expect(selector).toHaveValue("Custom");
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  await expect.poll(async () => (await offset(page))[0]).toBeGreaterThan(0);
  await grid.press("f");
  await expect.poll(() => offset(page)).toEqual([0, 0]);
  await grid.press("0");
  await expect(selector).toHaveValue("Default");
  await expect(readout).toHaveText(["5", "0", "0"]);
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
});

test("hand mode and zoom buttons keep a displayed point inspectable after resize", async ({ page }) => {
  await page.goto(app);
  await page.selectOption("#camera-view", "Top");
  await page.getByRole("button", { name: "Pan mode" }).click();
  const { x, y } = await center(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y - 30);
  await page.mouse.up();
  await expect.poll(() => offset(page)).toEqual([30, -30]);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  // The viewport can resize before the grid's ResizeObserver runs. Use the
  // redrawn plane as the signal that the marker has its new screen position.
  const plane = page.locator(".plane");
  const beforeResize = await plane.getAttribute("points");
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(plane).not.toHaveAttribute("points", beforeResize!);
  await page.locator("#grid").press("Shift+ArrowRight");
  await expect(page.locator("#coordinates b")).toHaveText(["5", "0", "0"]);
  const marker = await page.locator(".marker").boundingBox();
  await page.locator("#grid").press("Home");
  await expect(page.locator("#coordinates b")).toHaveText(["0", "0", "0"]);
  await page.mouse.move(marker!.x + marker!.width / 2, marker!.y + marker!.height / 2);
  await expect(page.locator("#coordinates b")).toHaveText(["5", "0", "0"]);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(page.locator("#zoom-level")).toHaveText("100%");
  await expect(page.locator("#camera-view")).toHaveValue("Top");
});

test("pinch zoom and two-finger pan work with emulated touch and release cleanly", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, offline: true, viewport: { width: 390, height: 844 } });
  await page.goto(app);
  const { x, y } = await center(page);
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", xs: number[]) =>
    session.send("Input.dispatchTouchEvent", {
      type, touchPoints: xs.map((dx, id) => ({ x: x + dx, y, id })),
    });
  await touch("touchStart", [-40, 40]);
  // Spread the two-finger gesture over display frames, including the stop before lift.
  const frame = () => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  for (let i = 1; i <= 10; i++) {
    await frame();
    await touch("touchMove", [-40 - 4 * i, 40 + 4 * i]);
  }
  for (let i = 1; i <= 10; i++) {
    await frame();
    await touch("touchMove", [-80 + 2 * i, 80 + 2 * i]);
  }
  await frame();
  await touch("touchEnd", []);
  await expect(page.locator("#zoom-level")).toHaveText("200%");
  await expect.poll(() => offset(page)).toEqual([20, 0]);
  await expect(page.locator("#grid")).not.toHaveClass(/dragging/);
  await session.detach();
  await page.getByRole("button", { name: "Reset camera" }).tap();
  await expect(page.locator("#zoom-level")).toHaveText("100%");
  await page.close();
});
