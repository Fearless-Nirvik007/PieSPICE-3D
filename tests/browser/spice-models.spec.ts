import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { maxLibraryBytes, modelLibrary, parseModels } from "../../editor/spice-models";
import { start } from "./workspace-server";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const example = "examples/semiconductor-bias.piespice.json";
const sample = "examples/semiconductor-models.lib";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function menu(page: Page, operation: "Import" | "Export") {
  await button(page, "File").click();
  await page.getByRole("menuitem", { name: operation + " SPICE models" }).click();
}
async function download(page: Page) {
  const preview = await page.locator("#models-preview").textContent();
  const pending = page.waitForEvent("download");
  await button(page, "Download .lib").click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe("PieSPICE-models.lib");
  const text = readFileSync(await file.path(), "utf8");
  expect(text).toEqual(preview);
  return text;
}

test("SPICE multipliers, continuations and independent field order normalize reversibly", () => {
  const cards = parseModels([
    "\ufeff* demonstration", ".MoDel 1N.test D(n = 2, is=10F) ; example",
    ".model Q-n NPN bf=1MEG IS=1e-3P $ comment", ".model q_p pnp (IS=1f BF=100)",
    ".model n NMOS (kp=100µ", "+ vto=500M level=1)", ".model p PMOS LEVEL=1 VTO=-.5 KP=100u // end",
  ].join("\r\n"));
  expect(cards).toEqual([
    { name: "1N.test", type: "diode", values: [1e-14, 2] },
    { name: "Q-n", type: "npn", values: [1e-15, 1e6] },
    { name: "q_p", type: "pnp", values: [1e-15, 100] },
    { name: "n", type: "nmos", values: [0.5, 0.0001] },
    { name: "p", type: "pmos", values: [-0.5, 0.0001] },
  ]);
  expect(parseModels(modelLibrary(cards))).toEqual(cards);
  expect(modelLibrary(cards)).toContain(".model n NMOS (LEVEL=1 VTO=0.5 KP=0.0001)\n");
});

test("unsupported statements, partial cards, invalid numbers and ambiguous libraries fail closed", () => {
  for (const line of [
    ".include path", ".control", ".end", ".subckt D a k", "D1 a b d", ".model z NJF VTO=1",
    ".model D0 D IS=1 N=1", ".model q NPN BF=100", ".model a D IS=1 N=0", ".model a D IS=1 n=1 N=2",
    ".model a D IS=1 N=1,", " .model a D IS=1,,N=1", ".model a D (IS=1 N=1", ".model a D IS=1 N={X}",
    ".model a D IS=1 N=1 RS=2", ".model a PNP IS=1 BF=1 extra", ".model a PNP IS=1 BF=1e999",
    ".model m NMOS VTO=1 KP=2", ".model m NMOS LEVEL=3 VTO=1 KP=1", ".model m PMOS LEVEL=1 KP=0 VTO=-1",
    ".model m PMOS LEVEL=1 VTO=-1 KP=1 W=1u", ".model m PMOS LEVEL=1 VTO=1e-999 KP=1",
    ".model ../bad D IS=1 N=1", ".model a D IS=1 N=1e17", ".model a D IS=1 N=1kOhm",
  ]) expect(() => parseModels(".model d0 D IS=1 N=1\n* next\n" + line)).toThrow(/Line 3/);
  for (const input of ["* empty", "+ orphan", "\0", "x".repeat(1025), " ".repeat(maxLibraryBytes + 1),
    Array.from({ length: 513 }, (_, i) => ".model d" + i + " D IS=1 N=1").join("\n"),
  ]) expect(() => parseModels(input)).toThrow();
});

test("offline presets survive a rejected replacement and support single or whole library export", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", r => requests.push(r.url()));
  await page.goto(app);
  await menu(page, "Import");
  await page.locator("#models-file").setInputFiles(sample);
  await expect(page.locator("#models-status")).toHaveText("5 valid models");
  await button(page, "Import models").click();
  await menu(page, "Import");
  const accept = page.locator("#models-accept");
  await page.locator("#models-source").fill(".model Fast NPN IS=1f BF=250\n.include secret");
  await expect(accept).toBeDisabled();
  await expect(page.locator("#models-status")).toContainText("Line 2");
  for (const [buffer, message] of [[Buffer.from([255]), "UTF-8"], [Buffer.alloc(maxLibraryBytes + 1), "256 KiB"]] as const) {
    await page.locator("#models-file").setInputFiles({ name: "test.lib", mimeType: "text/plain", buffer });
    await expect(page.locator("#models-status")).toContainText(message);
    await expect(accept).toBeDisabled();
  }
  await page.keyboard.press("Escape");
  await expect(button(page, "Undo")).toBeDisabled();
  await menu(page, "Export");
  const cards = parseModels(readFileSync(sample, "utf8"));
  expect(parseModels(await download(page))).toEqual(cards);
  await menu(page, "Export");
  await page.locator("#models-select").selectOption("DemoPNP");
  const single = await download(page);
  expect(parseModels(single)).toEqual([cards[2]]);
  await menu(page, "Import");
  await page.locator("#models-source").fill(single);
  await expect(accept).toBeEnabled();
  await page.keyboard.press("Escape");
  await button(page, "NPN").click();
  await button(page, "Place NPN").click();
  await expect(page.locator("#model-preset option")).toHaveCount(2);
  await page.locator("#model-preset").selectOption("DemoNPN");
  await expect(page.locator("#model-bf")).toHaveValue("100");
  await page.locator("#model-bf").fill("200");
  await expect(page.locator("#model-preset")).toHaveValue("");
  expect(requests.every(url => url === app || url.startsWith("blob:"))).toBe(true);
});

test("import and place on a narrow screen requires explicit MOS geometry", async ({ page }) => {
  await page.goto(app);
  await menu(page, "Import");
  await page.setViewportSize({ width: 320, height: 760 });
  await page.locator("#models-file").setInputFiles(sample);
  await page.locator("#models-select").selectOption("DemoPMOS");
  await expect(page.locator("#models-preview")).toContainText("VTO=-0.5");
  expect(await page.locator("#models-dialog").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await button(page, "Import and place").click();
  await expect(page.locator("#model-w")).toHaveValue("");
  await expect(page.locator("#model-vto")).toHaveValue("-0.5");
  await button(page, "Choose position").click();
  await expect(page.locator("#model-w")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#model-w").fill("10u");
  await page.locator("#model-l").fill("1u");
  await button(page, "Choose position").click();
  await page.locator("#grid").press("Enter");
  await expect(page.locator(".pmos")).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await menu(page, "Export");
  await expect(page.locator("#models-library")).toHaveValue("project");
  expect(parseModels(await download(page))).toEqual([{ name: "PS_M1", type: "pmos", values: [-0.5, 0.0001] }]);
});

test("ngspice reads all five exported models in an independent bias deck", async ({ page }, info) => {
  await page.goto(app);
  await page.locator("#open-project").setInputFiles(example);
  await expect(page.locator(".npn")).toHaveCount(1);
  await menu(page, "Export");
  const lib = await download(page);
  // Only the exact reference library is allowed in this fixed external solver check.
  expect(lib).toBe([
    "* PieSPICE 3D model library",
    ".model PS_D1 D (IS=1e-14 N=1)",
    ".model PS_M1 NMOS (LEVEL=1 VTO=0.5 KP=0.0001)",
    ".model PS_M2 PMOS (LEVEL=1 VTO=-0.5 KP=0.0001)",
    ".model PS_Q1 NPN (IS=1e-15 BF=100)",
    ".model PS_Q2 PNP (IS=1e-15 BF=100)", "",
  ].join("\n"));
  writeFileSync(info.outputPath("models.lib"), lib);
  writeFileSync(info.outputPath("bias.cir"), [
    "Independent bias check", ".include models.lib", ".temp 27", ".options tnom=27",
    "Vd d 0 0.6", "D1 d 0 PS_D1",
    "Vn n 0 1", "M1 n n 0 0 PS_M1 W=10u L=1u",
    "Vp p 0 -1", "M2 p p 0 0 PS_M2 W=10u L=1u",
    "Vc1 c 0 1", "Vb1 b 0 0.6", "Q1 c b 0 PS_Q1",
    "Vc2 cc 0 -1", "Vb2 bb 0 -0.6", "Q2 cc bb 0 PS_Q2",
    ".control", "op", "set numdgt=15", "print -i(vd)", "print -i(vn)", "print -i(vp)",
    "print -i(vc1)", "print -i(vc2)", "quit", ".endc", ".end", "",
  ].join("\n"));
  const solver = execFileSync("python", ["-c", "from core.ngspice import find_solver; print(find_solver())"], { encoding: "utf8" }).trim();
  const output = execFileSync(solver, ["-n", "-b", "bias.cir"], {
    cwd: info.outputDir, encoding: "utf8", timeout: 10000, env: { ...process.env, LC_ALL: "C" },
  });
  const currents = output.split(/\r?\n/).filter(line => line.startsWith("-i("));
  expect(currents).toHaveLength(5);
  [118.72e-6, 125e-6, -125e-6, 11.872e-6, -11.872e-6].forEach((amps, i) => {
    expect(Math.abs(Number(currents[i].split("=")[1]) / amps - 1)).toBeLessThan(1e-4);
  });
});

test.describe("local model interchange", () => {
  test.use({ offline: false });
  test("edit survives history and reopen, matches the circuit deck and doubles NMOS current", async ({ page }) => {
    const stop = await start(page);
    try {
      await page.locator("#open-project").setInputFiles(example);
      await expect(page.locator(".npn")).toHaveCount(1);
      await page.locator("#plan-layer").selectOption("1");
      await page.locator("#object-list").selectOption("M1");
      await page.locator("#grid").press("e");
      await button(page, "Import model").click();
      const source = page.locator("#models-source");
      await source.fill(".model other PMOS LEVEL=1 KP=200u VTO=-.5");
      await expect(button(page, "Use model")).toBeDisabled();
      await source.fill(".model NewD D IS=1f N=2\n.model NewM NMOS LEVEL=1 KP=200u VTO=.5");
      await expect(page.locator("#models-select option")).toHaveCount(1);
      await button(page, "Use model").click();
      await expect(page.locator("#model-w")).toHaveValue("0.00001");
      await expect(page.locator("#model-l")).toHaveValue("0.000001");
      await button(page, "Apply changes").click();
      await page.locator("#netlist").click();
      const deck = page.locator("#netlist-text");
      await button(page, "Undo").click();
      await expect(deck).toContainText("VTO=0.5 KP=0.0001");
      await button(page, "Redo").click();
      await expect(deck).toContainText("VTO=0.5 KP=0.0002");
      await menu(page, "Export");
      const exported = (await download(page)).trim().split("\n").slice(1);
      expect(exported).toHaveLength(5);
      expect(exported.sort()).toEqual((await deck.textContent())!.split("\n").filter(s => s.startsWith(".model ")).sort());
      const saving = page.waitForEvent("download");
      await page.keyboard.press("Control+s");
      const saved = readFileSync(await (await saving).path(), "utf8");
      expect(saved).not.toContain("NewM");
      const before = JSON.parse(readFileSync(example, "utf8")).circuit;
      before.components.find((c: {reference: string}) => c.reference === "M1").parameters[1].value_si = 0.0002;
      expect(JSON.parse(saved).circuit).toEqual(before);
      await page.reload();
      await page.locator("#open-project").setInputFiles({ name: "example.piespice.json", mimeType: "application/json", buffer: Buffer.from(saved) });
      await expect(page.locator(".nmos")).toHaveCount(1);
      await button(page, "Run").click();
      await button(page, "Devices").click();
      const current = page.locator("#results-view tbody tr").filter({ hasText: "M1" }).locator("td").nth(2);
      // Level 1 saturation: 0.5 * 200e-6 * (10/1) * (1 - 0.5)^2 A, plus solver leakage.
      expect(Math.abs(Number.parseFloat((await current.getAttribute("title"))!) - 250e-6)).toBeLessThan(3e-12);
    } finally { await stop(); }
  });
});
