import { expect, test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const picker = (page: Page) => page.getByRole("combobox", { name: "Active layer" });

async function checkRulers(page: Page) {
  // A vertical SVG line has zero geometric width even with a visible stroke.
  await expect(page.locator(".ruler")).toHaveCount(42);
  const tick = page.locator(".ruler").first();
  await expect(tick).toHaveCSS("stroke-width", "1px");
  await expect(tick).not.toHaveCSS("stroke", "none");
  await expect(page.locator(".tick").first()).toBeVisible();
  await expect(page.locator(".tick").first()).toHaveText("-10");
  await expect(page.locator(".tick").last()).toHaveText("10");
}

async function corners(page: Page) {
  return page.locator("#projection").evaluate(svg => {
    const plane = svg.querySelector<SVGPolygonElement>(".plane")!;
    return Array.from(plane.points, p => ({ x: p.x, y: p.y }));
  });
}

test("2D inspects only the active plane, preserving the 3D stack and previous camera", async ({ page }) => {
  await page.goto(app);
  await button(page, "Add layer").click();
  await button(page, "Add layer").click();
  await button(page, "Hide Layer 2").click();
  const grid = page.locator("#grid");
  await grid.press("w");
  await grid.press("Shift+a");
  await grid.press("=");
  await grid.press("Shift+ArrowRight");
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  const stackPoints = await corners(page);
  await button(page, "2D layer").click();
  await expect(page.locator(".context-plane")).toHaveCount(0);
  await expect(picker(page)).toHaveValue("3");
  await expect(page.locator("#camera-view")).toBeHidden();
  await expect(page.locator("#pan")).toBeHidden();
  await expect(page.locator(".axis-name")).toHaveText(["X", "Y"]);
  await expect(page.locator("#zoom-level")).toHaveText("100%");
  await expect(page.locator("#coordinates b")).toHaveText(["5", "0", "10"]);
  await grid.press("d");
  await grid.press("-");
  await expect(page.locator("#zoom-level")).toHaveText("80%");
  const planarPoints = await corners(page);
  await grid.press("3");
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  await expect(page.locator("#camera-view")).toHaveValue("Custom");
  await expect(page.locator(".context-plane")).toHaveCount(1);
  await expect(button(page, "Show Layer 2")).toBeEnabled();
  expect(await corners(page)).toEqual(stackPoints);
  await grid.press("2");
  await expect(page.locator("#zoom-level")).toHaveText("80%");
  expect(await corners(page)).toEqual(planarPoints);
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
});

test("2D coordinates stay aligned through drag, zoom, layer changes and fit", async ({ page }) => {
  await page.goto(app);
  await button(page, "Add layer").click();
  await button(page, "2D layer").click();
  const grid = page.getByRole("group", { name: "2D layer grid" });
  await checkRulers(page);
  const box = (await grid.boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const initial = await corners(page);
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 40, center.y - 12, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await corners(page))[0].x - initial[0].x).toBeCloseTo(40, 2);
  await grid.press("=");
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  const moved = await corners(page);
  const [bl, br, tr] = moved;
  const unit = (br.x - bl.x) / 20;
  expect(br.y).toBeCloseTo(bl.y);
  expect(tr.x).toBeCloseTo(br.x);
  expect(br.y - tr.y).toBeCloseTo(unit * 20);
  await grid.hover({ position: { x: bl.x + 14 * unit, y: bl.y - 7 * unit } });
  const xyz = page.locator("#coordinates b");
  await expect(xyz).toHaveText(["4", "-3", "5"]);
  await picker(page).selectOption("1");
  await expect(xyz).toHaveText(["4", "-3", "0"]);
  await expect(page.locator(".plane")).toHaveAttribute("data-layer", "1");
  expect(await corners(page)).toEqual(moved);
  await grid.press("f");
  await expect(page.locator("#zoom-level")).toHaveText("100%");
  expect(await corners(page)).toEqual(initial);
  await grid.press("0");
  await expect(button(page, "2D layer")).toHaveAttribute("aria-pressed", "true");
});

test("high zoom retains coordinate scales and toggling the grid keeps the layer", async ({ page }) => {
  await page.goto(app);
  const grid = page.locator("#grid");
  await grid.press("2");
  for (let i = 0; i < 10; i++) await grid.press("=");
  await expect(page.locator("#zoom-level")).toHaveText("800%");
  await expect(grid.locator(".tick").first()).toBeInViewport();
  await expect(grid.locator(".tick").last()).toBeInViewport();
  await button(page, "Grid lines").click();
  await expect(grid.locator(".ruler").first()).toHaveCSS("display", "none");
  await expect(grid.locator(".plane")).toHaveAttribute("data-layer", "1");
  await button(page, "Grid lines").click();
  await grid.press("0");
  await expect(page.locator("#zoom-level")).toHaveText("100%");
  await checkRulers(page);
});

test("planar layer picker shares names, isolation and deletion with the explorer", async ({ page }) => {
  await page.goto(app);
  await button(page, "View").click();
  await page.getByRole("menuitemcheckbox", { name: "2D layer" }).click();
  await button(page, "Add layer").click();
  await button(page, "Rename layer").click();
  await page.locator("#new-name").fill("Read 3");
  await button(page, "Rename").click();
  await expect(picker(page)).toHaveValue("2");
  await expect(picker(page).locator(":checked")).toHaveText("L2 · Read 3");
  await button(page, "Isolate").click();
  await picker(page).selectOption("1");
  await button(page, "3D stack").click();
  await expect(page.locator(".plane")).toHaveAttribute("data-layer", "1");
  await expect(page.locator(".context-plane")).toHaveCount(0);
  await expect(button(page, "Restore")).toBeEnabled();
  await button(page, "2D layer").click();
  await button(page, "Delete layer").click();
  await button(page, "Delete").click();
  await expect(picker(page)).toHaveValue("2");
  await expect(page.locator("#coordinates b")).toHaveText(["0", "0", "5"]);
  await button(page, "View").click();
  await page.getByRole("menuitem", { name: "Reset layout" }).click();
  await expect(button(page, "3D stack")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#layer-name")).toHaveText("Read 3");
});

test("narrow touch view allows inspection and switching layers with the explorer hidden", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, offline: true, viewport: { width: 320, height: 740 } });
  await page.goto(app);
  await button(page, "Add layer").tap();
  await button(page, "Explorer").tap();
  await button(page, "2D layer").tap();
  await checkRulers(page);
  await picker(page).selectOption("1");
  await expect(page.getByRole("complementary", { name: "Explorer" })).toBeHidden();
  const [bl, br] = await corners(page);
  const unit = (br.x - bl.x) / 20;
  await page.locator("#grid").tap({ position: { x: bl.x + 7 * unit, y: bl.y - 15 * unit } });
  await expect(page.locator("#coordinates b")).toHaveText(["-3", "5", "0"]);
  await picker(page).selectOption("2");
  await expect(page.locator("#coordinates b")).toHaveText(["-3", "5", "5"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.close();
});
