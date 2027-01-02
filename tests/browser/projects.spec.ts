import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { prepareProject, projectData } from "../../editor/project";
import type { Project } from "../../editor/project-format";
import { LayerStack } from "../../editor/layers";
import { WorkspaceObjects } from "../../editor/objects";

const app = pathToFileURL("dist/PieSPICE-3D.html").href;
const example = "examples/two-layer-divider.piespice.json";
const source = readFileSync(example, "utf8");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const upload = (page: Page, data: string) => page.locator("#open-project").setInputFiles({
  name: "test.piespice.json", mimeType: "application/json", buffer: Buffer.from(data),
});
async function file(page: Page, command: string) {
  await button(page, "File").click();
  await page.getByRole("menuitem", { name: new RegExp("^" + command) }).click();
}
async function save(page: Page, title?: string) {
  if (title) {
    await page.keyboard.press("Control+Shift+s");
    await page.locator("#project-title").fill(title);
  }
  const pending = page.waitForEvent("download");
  if (title) await button(page, "Download copy").click();
  else await page.keyboard.press("Control+s");
  const download = await pending;
  const data: Project = JSON.parse(readFileSync(await download.path(), "utf8"));
  expect(download.suggestedFilename()).toBe(data.name + ".piespice.json");
  return data;
}
async function keys(page: Page, ...sequence: string[]) {
  for (const key of sequence) await page.keyboard.press(key);
}

test("open the offline divider, save, reopen and match the Python circuit revision", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", req => requests.push(req.url()));
  await page.goto(app);
  const chooser = page.waitForEvent("filechooser");
  await file(page, "Open project");
  await (await chooser).setFiles(example);
  await expect(page.locator("#project-name")).toHaveText("Two-layer divider");
  await expect(page.locator(".via")).toHaveCount(2);
  await expect(page.locator(".wire")).toHaveCount(6);
  await expect(page.locator("#net-summary")).toHaveText("3 nets · 1 branch point");
  await button(page, "Check").click();
  await expect(page.locator("#check-summary")).toHaveText("No wiring issues found");
  await expect(button(page, "Undo")).toBeDisabled();
  const data = await save(page);
  expect(data).toEqual(JSON.parse(source));
  await page.reload();
  await upload(page, JSON.stringify(data));
  await expect(page.locator(".wire")).toHaveCount(6);
  const result = await save(page);
  expect(result).toEqual(data);
  const revisions = execFileSync("python", ["-c", [
    "import json,sys",
    "from core.circuit import Circuit",
    "from core.diagnostics import check_circuit",
    "for project in json.load(sys.stdin):",
    "    model = Circuit.from_json(json.dumps(project['circuit']))",
    "    assert not check_circuit(model)",
    "    print(model.revision)",
  ].join("\n")], { input: JSON.stringify([JSON.parse(source), result]), encoding: "utf8" });
  const [original, actual] = revisions.trim().split(/\s+/);
  expect(actual).toBe(original);
  await page.locator("#object-list").selectOption("Via 1");
  await keys(page, "m", "ArrowRight", "Enter");
  await expect(page.locator("#unsaved")).toBeVisible();
  await expect(page.locator(".landing.wired")).toHaveCount(4);
  await button(page, "Undo").click();
  await expect(page.locator("#unsaved")).toBeHidden();
  expect(await save(page)).toEqual(data);
  expect(requests.every(url => url === app || url.startsWith("blob:"))).toBe(true);
});

test("one layer with drawn bends, junctions, a rotated marker and incomplete wiring stays editable", async ({ page }) => {
  await page.goto(app);
  await button(page, "Marker").click();
  await keys(page, "Home", "Enter", "r", "j", "Home", "Shift+ArrowLeft", "Enter",
    "j", "Home", "Shift+ArrowRight", "Enter", "l", "Home", "Shift+ArrowLeft", "Enter",
    "Shift+ArrowUp", "r", "Enter", "Home", "Shift+ArrowRight", "Enter");
  await expect(page.locator(".wire")).toHaveCount(1);
  await keys(page, "j", "Home", "Shift+ArrowDown", "Enter", "Control+z");
  await keys(page, "l", "Home", "Shift+ArrowLeft", "Enter", "ArrowDown", "Enter");
  await expect(page.locator(".wire-preview")).toHaveCount(1);
  const data = await save(page, "Bends α");
  expect(data.drawing.markers[0].angle).toBe(90);
  expect(data.drawing.routes[0].bends).toHaveLength(1);
  expect(data.circuit.wires).toHaveLength(1);
  expect(data.drawing.next.junction).toBe(4);
  await file(page, "New project");
  await expect(page.locator(".wire, .wire-preview, .junction, .direction")).toHaveCount(0);
  await expect(button(page, "Redo")).toBeDisabled();
  await upload(page, JSON.stringify(data));
  await expect(page.locator(".junction")).toHaveCount(2);
  expect(await save(page)).toEqual(data);
  await page.locator("#grid").focus();
  await keys(page, "j", "Home", "Shift+ArrowDown", "Enter");
  await expect(page.locator("#object-list")).toHaveValue("J4");
  await button(page, "Undo").click();
  await expect(page.locator(".junction")).toHaveCount(2);
  await expect(button(page, "Undo")).toBeDisabled();
});

test("hidden, isolated and planar state, layer gaps, cameras and grid survive a fresh session", async ({ page }) => {
  await page.goto(app);
  await button(page, "Add layer").click();
  await button(page, "Delete layer").click();
  await button(page, "Delete").click();
  await button(page, "Add layer").click();
  await button(page, "Rename layer").click();
  await page.locator("#new-name").fill("Upper <device>");
  await page.locator("#new-name").press("Enter");
  await button(page, "Hide Layer 1").click();
  await button(page, "Isolate").click();
  await page.locator("#grid").focus();
  await keys(page, "a", "+", "2", "+", "+", "d");
  await page.locator("#lines").click();
  const data = await save(page, "Cameras");
  expect(data.stack.layers.map(l => l.number)).toEqual([1, 3]);
  expect(data.stack.layers[0].hidden).toBe(true);
  expect(data.stack.isolated).toBe(true);
  expect(data.view.planar).toBe(true);
  expect(data.view.lines).toBe(false);
  await page.reload();
  await upload(page, JSON.stringify(data));
  await expect(page.locator("#plan-layer")).toHaveValue("3");
  await expect(page.locator("#layer-name")).toHaveText("Upper <device>");
  await expect(page.locator("#zoom-level")).toHaveText("156%");
  expect(await save(page)).toEqual(data);
  await button(page, "3D stack").click();
  await expect(page.locator("#zoom-level")).toHaveText("125%");
  await expect(page.locator("#camera-view")).toHaveValue("Custom");
  await button(page, "Restore").click();
  await expect(button(page, "Show Layer 1")).toBeVisible();
  await button(page, "Add layer").click();
  await expect(page.locator("#layer-name")).toHaveText("Layer 4");
});

test("bad files and cancelled replacements preserve edits and history at narrow width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto(app);
  await button(page, "Marker").click();
  await keys(page, "Enter", "r", "Control+z");
  await button(page, "Save project").click();
  await page.locator("#project-title").fill("../bad");
  await button(page, "Download copy").click();
  await expect(page.locator("#project-error")).toBeVisible();
  await button(page, "Cancel").click();
  for (const invalid of ["{", source.replace('"unit": "V"', '"unit": "ohm"')]) {
    await upload(page, invalid);
    await expect(page.locator("#project-heading")).toHaveText("Could not open project");
    await button(page, "Close").click();
    await expect(page.locator(".direction")).toHaveCount(1);
    await expect(button(page, "Redo")).toBeEnabled();
  }
  await upload(page, source);
  await expect(button(page, "Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await button(page, "Redo").click();
  await expect(page.locator("#object-details")).toContainText("90°");
  await file(page, "New project");
  await button(page, "Cancel").click();
  await upload(page, source);
  await button(page, "Open “Two-layer divider”").click();
  await expect(page.locator(".direction")).toHaveCount(0);
  await expect(page.locator(".wire")).toHaveCount(6);
  await expect(button(page, "Undo")).toBeDisabled();
  await expect(page.locator("#unsaved")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("reject malformed records, unsupported versions, duplicate fields, numerical loss and broken references", () => {
  const bad: ((p: Project) => void)[] = [
    p => p.version++, p => p.circuit.schema_version++, p => p.circuit.layers.pop(),
    p => p.circuit.layers[0].id = p.circuit.id, p => p.stack.layers[0].hidden = true,
    p => p.circuit.components[0].terminals.reverse(), p => p.circuit.components[0].kind = "other",
    p => p.circuit.components[2].parameters[0].value_si = 0, p => p.circuit.components[1].reference = "G1",
    p => p.circuit.wires[0].start_id = p.circuit.components[2].terminals[0].id,
    p => p.circuit.wires[0].end_id = crypto.randomUUID(), p => p.circuit.junctions[0].x++,
    p => p.circuit.vias[0].junction_ids.reverse(), p => p.drawing.order.pop(),
    p => p.drawing.next.wire = 1, p => p.view.plan.elevation = 0, p => p.view.spatial.zoom = 0,
    p => p.drawing.routes[0].bends.push({ xFirst: false, point: { x: 0, y: 0, z: 5 } }),
  ];
  for (const change of bad) {
    const data: Project = JSON.parse(source);
    change(data);
    expect(() => prepareProject(JSON.stringify(data))).toThrow();
  }
  for (const invalid of [
    source.replace('"version": 1', '"version": 1, "version": 1'),
    source.replace('"value_si": 0.2', '"value_si": 1e-999'), source.replace('"value_si": 0.2', '"value_si": 1e999'),
    source.replace('"name": "Two-layer divider"', '"other": "Two-layer divider"'),
    source.replace('"hidden": false', '"hidden": 0'),
  ]) {
    expect(invalid).not.toBe(source);
    expect(() => prepareProject(invalid)).toThrow();
  }
  expect(() => prepareProject(" ".repeat(10 * 1024 * 1024) + source)).toThrow("10 MiB");
  const stack = new LayerStack();
  const items = new WorkspaceObjects(stack);
  const project = prepareProject(source);
  project.install(stack, items);
  expect(projectData(project.name, stack, items, project.view)).toEqual(JSON.parse(source));
});

test("new projects start with fresh circuit IDs and a first save reopens through the keyboard", async ({ page }) => {
  await page.goto(app);
  await page.keyboard.press("Control+s");
  await expect(page.locator("#project-title")).toBeFocused();
  await page.locator("#project-title").fill("Blank");
  const pending = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  const path = await (await pending).path();
  const blank: Project = JSON.parse(readFileSync(path, "utf8"));
  await button(page, "Marker").click();
  await page.keyboard.press("Enter");
  await file(page, "New project");
  await button(page, "Start new project").click();
  await expect(page.locator("#project-name")).toHaveText("Untitled");
  await expect(button(page, "Undo")).toBeDisabled();
  const fresh = await save(page, "Fresh");
  expect(fresh.circuit.id).not.toBe(blank.circuit.id);
  expect(fresh.circuit.layers[0].id).not.toBe(blank.circuit.layers[0].id);
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Control+o");
  await (await chooser).setFiles({ name: "blank.piespice.json", mimeType: "application/json", buffer: readFileSync(path) });
  await expect(page.locator("#project-name")).toHaveText("Blank");
  expect(await save(page)).toEqual(blank);
});

test("LC project checks units and domains before installing either device", () => {
  for (const ref of ["C1", "L1"]) {
    const project: Project = JSON.parse(readFileSync("examples/two-layer-lc-divider.piespice.json", "utf8"));
    const param = project.circuit.components.find(p => p.reference === ref)!.parameters[0];
    param.value_si = 0;
    expect(() => prepareProject(JSON.stringify(project))).toThrow("must be positive");
    param.value_si = 1e-6;
    param.unit = ref === "C1" ? "H" : "F";
    expect(() => prepareProject(JSON.stringify(project))).toThrow("Invalid parameter or unit");
  }
});

test("LC edits preserve IDs through history, 3D and planar views and saving", async ({ page }) => {
  await page.goto(app);
  const path = "examples/two-layer-lc-divider.piespice.json";
  await page.locator("#open-project").setInputFiles(path);
  await expect(page.locator(".capacitor")).toHaveCount(1);
  const original: Project = JSON.parse(readFileSync(path, "utf8"));
  expect(await save(page)).toEqual(original);
  for (const [ref, type, invalid, value, label, si] of [
    ["C1", "capacitor", "2 mH", "22 nF", "22 nF", 22e-9],
    ["L1", "inductor", "-1", "2.2u", "2.2 µH", 2.2e-6],
  ] as const) {
    await page.locator("#object-list").selectOption(ref);
    await page.locator("#grid").press("e");
    const field = page.locator("#component-value");
    await field.fill(invalid);
    await button(page, "Apply changes").click();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await field.fill(value);
    await button(page, "Apply changes").click();
    const part = page.locator("." + type + " .value");
    await expect(part).toContainText(label);
    await button(page, "Undo").click();
    await expect(part).not.toContainText(label);
    await button(page, "Redo").click();
    await button(page, "3D stack").click();
    await expect(part).toContainText(label);
    await button(page, "2D layer").click();
    original.circuit.components.find(p => p.reference === ref)!.parameters[0].value_si = si;
  }
  const changed = await save(page);
  expect(changed.circuit).toEqual(original.circuit);
  await upload(page, JSON.stringify(changed));
  await expect(page.locator(".capacitor .value")).toContainText("22 nF");
  await expect(page.locator(".inductor .value")).toContainText("2.2 µH");
});

test("controlled source links survive rename, history, layer deletion and project round trips", async ({ page }) => {
  await page.goto(app);
  const path = "examples/controlled-sources.piespice.json";
  const project: Project = JSON.parse(readFileSync(path, "utf8"));
  await page.locator("#open-project").setInputFiles(path);
  await expect(page.locator(".cccs")).toHaveCount(1);
  expect(await save(page)).toEqual(project);
  await page.locator("#plan-layer").selectOption("1");
  await page.locator("#object-list").selectOption("V1");
  await page.locator("#grid").press("e");
  await page.locator("#component-name").fill("Vsense");
  await button(page, "Apply changes").click();
  const renamed = await save(page);
  const sense = project.circuit.components.find(p => p.reference === "V1")!;
  sense.reference = "Vsense";
  expect(renamed.circuit).toEqual(project.circuit);
  const deck = page.locator("#netlist-text");
  await page.locator("#netlist").click();
  await expect(deck).toContainText("F1 N3 0 Vsense 3");
  await expect(deck).toContainText("H1 N5 0 Vsense 4000");
  await page.locator("#object-list").selectOption("Vsense");
  await page.locator("#grid").press("Delete");
  await expect(page.locator("#object-warning")).toContainText("F1, H1");
  await page.locator("#confirm-object").click();
  await button(page, "Check").click();
  await expect(page.locator('[data-code="missing_control"]')).toHaveCount(2);
  await expect(deck).toBeEmpty();
  await button(page, "Undo").click();
  await page.locator("#netlist").click();
  await expect(deck).toContainText("F1 N3 0 Vsense 3");
  await button(page, "Delete layer").click();
  await page.locator("#confirm-layer").click();
  await button(page, "Check").click();
  await expect(page.locator('[data-code="missing_control"]')).toHaveCount(2);
  await button(page, "Undo").click();
  await page.locator("#netlist").click();
  await expect(deck).toContainText("H1 N5 0 Vsense 4000");
  await page.locator("#plan-layer").selectOption("2");
  await page.locator("#object-list").selectOption("F1");
  await page.locator("#grid").press("e");
  await expect(page.locator("#control-source")).toHaveValue(sense.id);
  await expect(page.locator(".cccs .value")).toContainText("I(Vsense)");
  await page.locator("#component-value").fill("-2");
  await button(page, "Apply changes").click();
  await expect(deck).toContainText("F1 N3 0 Vsense -2");
  await button(page, "Undo").click();
  await page.locator("#netlist").click();
  await expect(deck).toContainText("F1 N3 0 Vsense 3");
  await button(page, "Redo").click();
  const edited = await save(page);
  await page.reload();
  await upload(page, JSON.stringify(edited));
  await expect(page.locator(".cccs")).toHaveCount(1);
  await page.locator("#netlist").click();
  await expect(deck).toContainText("F1 N3 0 Vsense -2");
});

test("controlled source files reject dangling IDs and references to other device kinds", () => {
  const project: Project = JSON.parse(readFileSync("examples/controlled-sources.piespice.json", "utf8"));
  const parts = project.circuit.components;
  const f = parts.find(p => p.reference === "F1")!;
  for (const id of [parts.find(p => p.reference === "E1")!.id, crypto.randomUUID(), "V1"]) {
    f.control_id = id;
    expect(() => prepareProject(JSON.stringify(project))).toThrow();
  }
});

test("semiconductor edits preserve pin identities, history and gate diagnostics", async ({ page }) => {
  const path = "examples/semiconductor-bias.piespice.json";
  await page.goto(app);
  await page.locator("#open-project").setInputFiles(path);
  await expect(page.locator(".npn")).toHaveCount(1);
  const original = await save(page);
  expect(original).toEqual(JSON.parse(readFileSync(path, "utf8")));
  await page.locator("#plan-layer").selectOption("1");
  await page.locator("#object-list").selectOption("M1");
  await page.locator("#grid").press("e");
  await page.locator("#model-w").fill("0");
  await button(page, "Apply changes").click();
  await expect(page.locator("#model-w")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#model-w").fill("20 µm");
  await button(page, "Apply changes").click();
  await page.locator("#netlist").click();
  const deck = page.locator("#netlist-text");
  await expect(deck).toContainText("PS_M1 W=0.00002 L=0.000001");
  await button(page, "Undo").click();
  await expect(deck).toContainText("PS_M1 W=0.00001 L=0.000001");
  await button(page, "Redo").click();
  const edited = await save(page);
  const mos = original.circuit.components.find(c => c.reference === "M1")!;
  mos.parameters.find(p => p.name === "w")!.value_si = 0.00002;
  expect(edited.circuit).toEqual(original.circuit);
  await page.reload();
  await upload(page, JSON.stringify(edited));
  await page.locator("#netlist").click();
  await expect(deck).toContainText("PS_M1 W=0.00002 L=0.000001");
  await page.locator("#object-list").selectOption("W3");
  await page.locator("#grid").press("Delete");
  await page.locator("#confirm-object").click();
  await button(page, "Check").click();
  await expect(page.locator('[data-code="floating_island"]')).toContainText("M1.G");
});
