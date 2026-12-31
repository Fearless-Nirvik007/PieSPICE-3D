import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "vite";

// Bundle the app into one file so file:// works offline without a module server.
const result = await build({
  configFile: false,
  publicDir: false,
  build: {
    write: false,
    lib: { entry: "editor/main.ts", formats: ["iife"], name: "PieSpice" },
  },
});
const files = [result].flat().flatMap(item => item.output);
if (files.length !== 1 || files[0].type !== "chunk") {
  throw new Error("The standalone build requires a single JavaScript bundle");
}

let html = await readFile("editor/index.html", "utf8");
const styles = await readFile("editor/style.css", "utf8");
function inline(tag, replacement) {
  if (!html.includes(tag)) throw new Error("Missing entry tag " + tag);
  html = html.replace(tag, () => replacement);
}
inline('<link rel="stylesheet" href="./style.css">', `<style>${styles}</style>`);
inline('<script type="module" src="./main.ts"></script>', `<script>${files[0].code}</script>`);
for (const file of ["LICENSE", "node_modules/three/LICENSE"]) {
  const license = await readFile(file, "utf8");
  html = html.replace("</head>", () => `<!--\n${license}\n-->\n</head>`);
}
await mkdir("dist", { recursive: true });
await writeFile("dist/PieSPICE-3D.html", html);
