import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  forbidOnly: true,
  retries: 0,
  reporter: process.env.GITHUB_ACTIONS ? "github" : "list",
  use: {
    browserName: "chromium",
    channel: process.env.PIESPICE_BROWSER || "chrome",
    offline: true,
    screenshot: "only-on-failure",
    launchOptions: {
      args: process.env.GITHUB_ACTIONS ? ["--use-angle=swiftshader"] : [],
    },
  },
});
