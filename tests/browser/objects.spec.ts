import { expect, test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const picker = (page: Page) => page.getByRole("combobox", { name: "Select object" });
const details = (page: Page) => page.locator("#object-details");

// Interpolate independently from the corners of the displayed 20 × 20 plane.
async function point(page: Page, x: number, y: number) {
  // A redraw replaces the plane. Read the current corners and viewport together.
  const viewport = page.locator("#projection");
  await viewport.locator(".plane").waitFor({ state: "attached" });
  return viewport.evaluate((svg, [x, y]) => {
    const rect = svg.getBoundingClientRect();
    const [a, b, , d] = Array.from(svg.querySelector<SVGPolygonElement>(".plane")!.points);
    return {
      x: rect.left + a.x + ((x + 10) * (b.x - a.x) + (y + 10) * (d.x - a.x)) / 20,
      y: rect.top + a.y + ((x + 10) * (b.y - a.y) + (y + 10) * (d.y - a.y)) / 20,
    };
  }, [x, y]);
}

async function click(page: Page, x: number, y: number) {
  const p = await point(page, x, y);
  await page.mouse.click(p.x, p.y);
}

async function place(page: Page, x: number, y: number) {
  await button(page, "Marker").click();
  await click(page, x, y);
}

test("one annotation follows both views, snapped drag, rotation and camera changes", async ({ page }) => {
  await page.goto(app);
  await expect(button(page, "Move")).toBeDisabled();
  await expect(button(page, "Delete object")).toBeDisabled();
  await place(page, 2.2, -3.1);
  await expect(details(page)).toHaveText("X 2 Y -3 Z 0 · 0°");
  await click(page, -5, 0);
  await expect(button(page, "Rotate")).toBeDisabled();
  await click(page, 2, -3);
  await expect(picker(page)).toHaveValue("M1");
  const a = await point(page, 2, -3);
  const b = await point(page, -4.1, 6.2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await expect(details(page)).toHaveText("X 2 Y -3 Z 0 · 0°");
  await page.mouse.up();
  await expect(details(page)).toHaveText("X -4 Y 6 Z 0 · 0°");
  await expect(page.locator("#camera-view")).toHaveValue("Default");
  await page.keyboard.press("Control+z");
  await expect(details(page)).toHaveText("X 2 Y -3 Z 0 · 0°");
  await page.keyboard.press("Control+y");
  await expect(details(page)).toHaveText("X -4 Y 6 Z 0 · 0°");
  await button(page, "Rotate").click();
  await button(page, "2D layer").click();
  await expect(page.locator(".ruler")).toHaveCount(42);
  await expect(page.locator(".selected.direction path")).toHaveAttribute("transform", "rotate(-90)");
  await button(page, "Zoom in").click();
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  await button(page, "Move").click();
  await click(page, 3, -2);
  await button(page, "3D stack").click();
  await expect(page.locator(".ruler")).toHaveCount(0);
  await expect(details(page)).toHaveText("X 3 Y -2 Z 0 · 90°");
  await expect(page.locator(".direction")).toHaveCount(1);
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
  await expect(button(page, "Run")).toBeDisabled();
});

test("keyboard and menus edit only the selection and deletion requires confirmation", async ({ page }) => {
  await page.goto(app);
  await button(page, "Place").click();
  await page.getByRole("menuitem", { name: "Direction marker" }).click();
  for (const key of ["Home", "Shift+ArrowRight", "Enter", "Shift+r"]) await page.keyboard.press(key);
  await expect(details(page)).toHaveText("X 5 Y 0 Z 0 · 270°");
  await page.keyboard.press("r");
  await page.keyboard.press("m");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");
  await expect(details(page)).toHaveText("X 5 Y 0 Z 0 · 0°");
  await button(page, "Edit").click();
  await page.getByRole("menuitem", { name: /^Move/ }).click();
  for (const key of ["Shift+ArrowRight", "ArrowRight", "ArrowDown", "Enter"]) await page.keyboard.press(key);
  await expect(details(page)).toHaveText("X 10 Y -1 Z 0 · 0°");
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toContainText("M1");
  await expect(button(page, "Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".selected.direction")).toHaveCount(1);
  await button(page, "Delete object").click();
  await button(page, "Delete").click();
  await expect(page.locator(".direction")).toHaveCount(0);
  await expect(picker(page)).toBeDisabled();
  await expect(button(page, "Rotate")).toBeDisabled();
});

test("overlapping layers keep separate markers across isolation and layer deletion", async ({ page }) => {
  await page.goto(app);
  await place(page, 1, 4);
  await button(page, "Add layer").click();
  await expect(button(page, "Move")).toBeDisabled();
  await expect(page.locator(".direction.context")).toHaveText("M1");
  await place(page, 1, 4);
  await button(page, "Rotate").click();
  await expect(details(page)).toHaveText("X 1 Y 4 Z 5 · 90°");
  await button(page, "Isolate").click();
  await expect(page.locator(".direction")).toHaveText("M2");
  await button(page, "2D layer").click();
  await page.locator("#plan-layer").selectOption("1");
  await expect(page.locator(".direction")).toHaveText("M1");
  await picker(page).selectOption("M1");
  await expect(details(page)).toHaveText("X 1 Y 4 Z 0 · 0°");
  await button(page, "Delete layer").click();
  await expect(page.getByRole("dialog")).toContainText("and 1 marker");
  await button(page, "Delete").click();
  await button(page, "3D stack").click();
  await expect(page.locator(".direction")).toHaveText("M2");
  await picker(page).selectOption("M2");
  await expect(details(page)).toHaveText("X 1 Y 4 Z 5 · 90°");
  await page.reload();
  await expect(picker(page)).toBeDisabled();
  await expect(page.locator(".direction")).toHaveCount(0);
});

test("occupied points, cancelled drags and out-of-grid drops preserve coordinates", async ({ page }) => {
  await page.goto(app);
  await button(page, "2D layer").click();
  await expect(page.locator(".ruler")).toHaveCount(42);
  await place(page, -5, 1);
  await place(page, -5, 1);
  await expect(page.locator("#grid-help")).toContainText("M1 occupies");
  await click(page, 3, 1);
  await button(page, "Move").click();
  await click(page, -5, 1);
  await expect(page.locator("#grid-help")).toContainText("M1 occupies");
  await page.keyboard.press("Escape");
  const a = await point(page, 3, 1);
  const b = await point(page, -3, -2);
  for (const cancel of ["Escape", "outside", "occupied"]) {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await expect(page.locator("#grid-help")).toContainText("Release to move M2");
    if (cancel === "Escape") await page.keyboard.press("Escape");
    else if (cancel === "outside") await page.mouse.move(2, 2);
    else {
      const c = await point(page, -5, 1);
      await page.mouse.move(c.x, c.y);
    }
    await page.mouse.up();
    await expect(details(page)).toHaveText("X 3 Y 1 Z 0 · 0°");
  }
  await expect(page.locator(".direction")).toHaveCount(2);
  await button(page, "Undo").click();
  await expect(page.locator(".direction")).toHaveCount(1);
});

test("edge-on views block ambiguous pointer edits and allow inspector selection", async ({ page }) => {
  await page.goto(app);
  await place(page, 1, 2);
  await page.locator("#camera-view").selectOption("Front");
  await expect(page.locator("#grid-help")).toContainText("edge-on");
  await place(page, 3, 2);
  await expect(page.locator(".direction")).toHaveCount(1);
  await picker(page).selectOption("M1");
  await page.keyboard.press("r");
  await expect(details(page)).toHaveText("X 1 Y 2 Z 0 · 90°");
});

test("interrupting a drag with a second finger or touch cancellation leaves the marker in place", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, offline: true });
  await page.goto(app);
  await place(page, 0, 0);
  const session = await page.context().newCDPSession(page);
  const start = await point(page, 0, 0);
  const destination = await point(page, 5, 1);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    ...points: { x: number; y: number }[]) => session.send("Input.dispatchTouchEvent", {
      type, touchPoints: points.map((p, id) => ({ ...p, id })),
    });
  const selected = page.locator(".direction.selected");
  const original = await selected.getAttribute("transform");
  for (const cancel of [true, false]) {
    await touch("touchStart", start);
    await touch("touchMove", destination);
    await expect(selected).not.toHaveAttribute("transform", original!);
    if (cancel) await touch("touchCancel");
    else {
      await touch("touchStart", destination, start);
      await touch("touchEnd");
    }
    await expect(selected).toHaveAttribute("transform", original!);
    await expect(details(page)).toHaveText("X 0 Y 0 Z 0 · 0°");
  }
  await session.detach();
  await page.close();
});

test("touch placement, selection and movement fit a 320 px workspace", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, offline: true, viewport: { width: 320, height: 740 } });
  await page.goto(app);
  const tap = async (x: number, y: number) => {
    const p = await point(page, x, y);
    await page.touchscreen.tap(p.x, p.y);
  };
  await button(page, "Marker").tap();
  await tap(2, 1);
  await tap(-5, 3);
  await expect(button(page, "Move")).toBeDisabled();
  await tap(2, 1);
  await button(page, "Rotate").tap();
  await button(page, "Move").tap();
  await tap(-4, -1);
  await expect(details(page)).toHaveText("X -4 Y -1 Z 0 · 90°");
  await expect(button(page, "Delete object")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.close();
});
