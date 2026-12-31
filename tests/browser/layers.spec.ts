import { expect, test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { LayerStack } from "../../editor/layers";
import { gridProjection, presets, step, viewFor, type Preset } from "../../editor/coordinates";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const active = (page: Page) => page.locator("#layer-list [aria-current=true]");
const heights = (stack: LayerStack) => stack.visible.map(layer => layer.z);

test("names, heights and identifiers survive edits and gaps", () => {
  const stack = new LayerStack();
  stack.removeActive();
  expect(stack.layers).toHaveLength(1);
  expect(stack.rename(" Layer 2 ")).toBe("");
  stack.add();
  expect(stack.active.name).not.toBe("Layer 2");
  expect(stack.rename("  LAYER 2 ")).not.toBe("");
  expect(stack.rename("a".repeat(49))).not.toBe("");
  stack.add();
  stack.select(stack.layers[1]);
  stack.removeActive();
  expect(heights(stack)).toEqual([0, 10]);
  expect(stack.active.id).toBe(1);
  stack.add();
  expect(stack.active.id).toBe(4);
  expect(heights(stack)).toEqual([0, 10, 15]);
});

test("isolation suspends hidden states and deletion always recovers a visible layer", () => {
  const stack = new LayerStack();
  stack.add();
  stack.add();
  const [base, middle, top] = stack.layers;
  stack.toggleVisibility(middle);
  stack.toggleIsolation();
  stack.select(middle);
  expect(heights(stack)).toEqual([5]);
  stack.toggleIsolation();
  expect(heights(stack)).toEqual([0, 10]);
  expect(stack.active).toBe(base);
  stack.toggleVisibility(base);
  expect(stack.active).toBe(top);
  stack.toggleVisibility(top);
  expect(heights(stack)).toEqual([10]);
  stack.removeActive();
  expect(heights(stack)).toEqual([5]);
  stack.showAll();
  expect(heights(stack)).toEqual([0, 5]);
});

test("all camera presets fit elevated stacks and inspection targets the active height", () => {
  for (const name of Object.keys(presets) as Preset[]) {
    const view = viewFor(name);
    const { project } = gridProjection(310, 240, view, 55, 15, 90);
    for (const z of [15, 90]) {
      for (const x of [-10, 10]) {
        for (const y of [-10, 10]) {
          const p = project(x, y, z);
          expect(Math.abs(p.x - 155)).toBeLessThan(155);
          expect(Math.abs(p.y - 120)).toBeLessThan(120);
        }
      }
    }
    view.zoom = 1.8;
    view.panX = -0.1;
    view.panY = 0.08;
    for (const z of [15, 55, 90]) {
      const changed = gridProjection(850, 470, view, z, 15, 90);
      const p = changed.project(-4, 7);
      expect(changed.inspect(p.x, p.y)).toEqual(view.elevation === 0 ? null : { x: -4, y: 7, z });
    }
  }
  expect(step({ x: 2, y: 2, z: 15 }, -1, 2)).toEqual({ x: 1, y: 4, z: 15 });
});

test("stack controls update active plane, visibility and readout independently of results", async ({ page }) => {
  await page.goto(app);
  await expect(button(page, "Delete layer")).toBeDisabled();
  await expect(button(page, "Hide Layer 1")).toBeDisabled();
  await button(page, "Add layer").click();
  await button(page, "Add layer").click();
  const readout = page.locator("#coordinates b");
  await expect(readout).toHaveText(["0", "0", "10"]);
  await expect(page.locator(".context-plane")).toHaveCount(2);
  await page.locator("#grid").press("ArrowRight");
  await page.locator("#layer-list").getByText("Layer 2").click();
  await expect(readout).toHaveText(["1", "0", "5"]);
  await expect(page.locator(".plane")).toHaveAttribute("data-layer", "2");
  await button(page, "Hide Layer 2").click();
  await expect(active(page)).toContainText("Layer 1");
  await button(page, "Isolate").click();
  await expect(page.locator(".context-plane")).toHaveCount(0);
  await page.locator("#layer-list").getByText("Layer 3").click();
  await button(page, "Restore").click();
  await expect(page.locator(".context-plane")).toHaveCount(1);
  await expect(button(page, "Show Layer 2")).toBeEnabled();
  await button(page, "Show all layers").click();
  await expect(page.locator(".context-plane")).toHaveCount(2);
  await page.selectOption("#camera-view", "Top");
  await expect(page.locator(".axis-name")).toHaveText(["X", "Y"]);
  const box = (await page.locator("#grid").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(readout).toHaveText(["0", "0", "10"]);
  await expect(page.getByRole("tabpanel")).toHaveText("No simulation results");
});

test("rename validation and confirmation protect against unintended edits", async ({ page }) => {
  await page.goto(app);
  await button(page, "Add layer").click();
  await button(page, "Rename layer").press("Enter");
  const input = page.getByRole("textbox", { name: "Layer name" });
  await expect(input).toBeFocused();
  for (const name of [" ", "  lAyEr 1 "]) {
    await input.fill(name);
    await input.press("Enter");
    await expect(page.getByRole("alert")).not.toBeEmpty();
  }
  await input.fill("  Read <top>  ");
  await input.press("Enter");
  await expect(active(page)).toContainText("Read <top>");
  await expect(active(page)).toBeFocused();
  await button(page, "Delete layer").click();
  await expect(page.getByRole("dialog")).toContainText("Read <top>");
  await expect(button(page, "Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(active(page)).toContainText("Read <top>");
  await button(page, "Delete layer").click();
  await button(page, "Delete").click();
  await expect(button(page, "Delete layer")).toBeDisabled();
  await expect(active(page)).toContainText("Layer 1");
});

test("menus recover hidden explorer and narrow layouts keep layer actions reachable", async ({ page }) => {
  await page.goto(app);
  await button(page, "Explorer").click();
  await button(page, "Circuit").click();
  await page.getByRole("menuitem", { name: "Add layer" }).click();
  await expect(active(page)).toContainText("Layer 2");
  await button(page, "View").click();
  await page.getByRole("menuitemcheckbox", { name: "Isolate layer" }).click();
  await expect(page.locator("#layer-caption")).toHaveText("Isolated layer");
  await button(page, "View").click();
  await page.getByRole("menuitem", { name: "Show all layers" }).click();
  await expect(page.locator(".context-plane")).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 680 });
  await button(page, "Rename layer").click();
  await page.locator("#new-name").fill("R".repeat(48));
  await button(page, "Rename").click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.reload();
  await expect(page.locator(".layer-row")).toHaveCount(1);
});
