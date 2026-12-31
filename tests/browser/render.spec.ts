import { expect, test } from "@playwright/test";
import { build } from "vite";

test("a local Three.js bundle renders a visible cube without network requests", async ({ page }) => {
  const output = await build({
    configFile: false,
    publicDir: false,
    logLevel: "error",
    build: {
      write: false,
      lib: { entry: "tests/browser/cube.ts", formats: ["iife"], name: "CubeCheck" },
    },
  });
  const chunk = [output].flat().flatMap(item => "output" in item ? item.output : [])
    .find(item => item.type === "chunk" && item.isEntry);
  if (!chunk || chunk.type !== "chunk") throw new Error("Missing Vite entry bundle");

  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => requests.push(request.url()));
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({ content: chunk.code });
  expect(errors).toEqual([]);

  const result = await page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("WebGL 2 is unavailable");
    const total = canvas.width * canvas.height;
    const pixels = new Uint8Array(total * 4);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let green = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < 10 && pixels[i + 1] > 240 && pixels[i + 2] < 10) green++;
    }
    return { fraction: green / total, error: gl.getError() };
  });
  expect(requests).toEqual([]);
  expect(result.error).toBe(0);
  // Allow different rasterizers, but reject blank or solid-color frames.
  expect(result.fraction).toBeGreaterThan(0.06);
  expect(result.fraction).toBeLessThan(0.49);
});
