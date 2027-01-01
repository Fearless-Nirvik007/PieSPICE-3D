import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { Project } from "../../editor/project-format";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const example = "examples/two-layer-divider.piespice.json";
const expected = "* PieSPICE 3D\nR1 N1 N2 10000\nR2 N2 0 30000\nV1 N1 0 DC 0.2\n.end\n";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

function python(project: Project) {
  return execFileSync("python", ["-c", [
    "import sys",
    "from core.circuit import Circuit",
    "from core.netlist import generate_netlist",
    "model = Circuit.from_json(sys.stdin.buffer.read().decode('utf8'))",
    "sys.stdout.buffer.write(generate_netlist(model).text.encode('ascii'))",
  ].join("\n")], { input: JSON.stringify(project.circuit), encoding: "utf8" });
}

async function exported(page: Page, menu = false) {
  const pending = page.waitForEvent("download");
  if (menu) {
    await button(page, "File").click();
    await page.getByRole("menuitem", { name: "Export netlist" }).click();
  } else await button(page, "Export .cir").click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe("Two-layer divider.cir");
  const text = readFileSync(await file.path(), "utf8");
  expect(await page.locator("#netlist-text").textContent()).toBe(text);
  return text;
}

test("offline export matches Python, hand-written divider and inspector on hidden layers", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", req => requests.push(req.url()));
  await page.goto(app);
  await page.locator("#open-project").setInputFiles(example);
  await expect(page.locator("#project-name")).toHaveText("Two-layer divider");
  expect(await exported(page, true)).toBe(expected);
  expect(python(JSON.parse(readFileSync(example, "utf8")))).toBe(expected);
  await page.locator("#object-list").selectOption("V1");
  await page.locator("#net-pins button").first().click();
  await expect(page.locator("#net-members")).toContainText("N1 · 2 wires");
  await expect(page.locator("#net-members")).toContainText("R1.1");
  await button(page, "2D layer").click();
  await button(page, "Isolate").click();
  expect(await exported(page)).toBe(expected);
  await expect(page.locator("#unsaved")).toBeHidden();
  await expect(button(page, "Undo")).toBeDisabled();
  await expect(page.locator("#results-view")).toHaveText("No simulation results");
  await expect(page.locator("#log-view")).toHaveText("No solver messages");
  expect(requests.every(url => url === app || url.startsWith("blob:"))).toBe(true);
});

test("connection edits, warnings, errors and undo refresh the deck and export controls", async ({ page }) => {
  await page.goto(app);
  await page.locator("#open-project").setInputFiles(example);
  await expect(page.locator("#project-name")).toHaveText("Two-layer divider");
  await page.locator("#netlist").click();
  const remove = async (name: string) => {
    await page.locator("#object-list").selectOption(name);
    await page.locator("#grid").press("Delete");
    await page.locator("#confirm-object").click();
  };
  await remove("W6");
  await expect(page.locator("#netlist-summary")).toContainText("2 warnings");
  expect(await exported(page)).toBe(expected.replace("R2 N2 0", "R2 N2 N3"));
  await expect(page.locator("#unsaved")).toBeVisible();
  await remove("W5");
  await expect(page.locator("#netlist-text")).toBeEmpty();
  await expect(button(page, "Export .cir")).toBeDisabled();
  await button(page, "File").click();
  await expect(page.getByRole("menuitem", { name: "Export netlist" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await button(page, "Review checks").click();
  await expect(page.locator("#check-list")).toContainText("Floating circuit");
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  expect(await exported(page, true)).toBe(expected);
  await button(page, "Redo").click();
  await expect(page.locator("#netlist-text")).toContainText("R2 N2 N3");
});

test("signed SI values, renamed references and project replacement cannot reuse stale text", async ({ page }) => {
  const data: Project = JSON.parse(readFileSync(example, "utf8"));
  data.circuit.components[0].parameters[0].value_si = -2e-7;
  data.circuit.components[2].parameters[0].value_si = 1e-6;
  data.circuit.components[3].reference = "r_load";
  data.circuit.layers[0].name = ".control";
  await page.goto(app);
  await page.locator("#netlist").click();
  await page.locator("#open-project").setInputFiles({
    name: "test.piespice.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
  await expect(page.locator("#project-name")).toHaveText(data.name);
  const text = await exported(page);
  expect(text).toBe(python(data));
  expect(text).toBe(expected.replace("0.2", "-2e-7").replace("10000", "0.000001").replace("R2", "r_load"));
  await page.locator("#object-list").selectOption("V1");
  await page.locator("#grid").press("e");
  await page.locator("#component-value").fill("0");
  await button(page, "Apply changes").click();
  await expect(page.locator("#netlist-text")).toContainText("V1 N1 0 DC 0");
  await button(page, "Undo").click();
  await page.setViewportSize({ width: 320, height: 760 });
  expect(await page.locator("#netlist-text").textContent()).toBe(text);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await button(page, "File").click();
  await page.getByRole("menuitem", { name: "New project" }).click();
  await expect(page.locator("#netlist-text")).toBeEmpty();
  await expect(button(page, "Export .cir")).toBeDisabled();
});
