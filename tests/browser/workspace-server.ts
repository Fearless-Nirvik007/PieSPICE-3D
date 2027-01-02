import { expect, type Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";

export async function start(page: Page, missing = false) {
  const env = { ...process.env };
  if (missing) env.NGSPICE = join(process.cwd(), "missing-solver");
  const server = spawn("python", ["-m", "core.workspace", "--no-browser"], {
    windowsHide: true, stdio: ["ignore", "pipe", "inherit"], env,
  });
  const stopped = once(server, "exit");
  const stop = async () => {
    if (server.exitCode === null && server.signalCode === null) server.kill();
    await stopped;
  };
  try {
    const line = await Promise.race([
      once(server.stdout, "data").then(([data]) => String(data).split(/\r?\n/)[0]),
      stopped.then(() => { throw new Error("Local workspace closed before startup"); }),
    ]);
    expect(line).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    await page.route("**/*", route => route.request().url().startsWith(line) ?
      route.continue() : route.abort());
    await page.goto(line);
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
