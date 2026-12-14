import { defineConfig, devices } from "@playwright/test";

const WEB_URL = process.env.E2E_WEB_URL ?? "http://localhost:3000";
const API_URL = process.env.E2E_API_URL ?? "http://localhost:4000/api/v1";
const API_PORT = new URL(API_URL).port || "4000";
const reuseExistingServer = !process.env.CI;

/**
 * The dashboard talks to the API in the browser, so the Next dev server is
 * started with the matching NEXT_PUBLIC_API_URL. In CI both servers are managed
 * here; locally an already running API or web server is reused.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "pnpm --filter @med/api dev",
      url: `${API_URL}/health`,
      reuseExistingServer,
      timeout: 120_000,
      env: { API_PORT, WEB_ORIGIN: WEB_URL },
    },
    {
      command: "pnpm --filter @med/web dev",
      url: `${WEB_URL}/login`,
      reuseExistingServer,
      timeout: 120_000,
      env: { NEXT_PUBLIC_API_URL: API_URL },
    },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
