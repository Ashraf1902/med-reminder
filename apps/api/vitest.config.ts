import { defineConfig } from "vitest/config";

// Kept in sync with test/helpers/env.ts: config files are loaded by esbuild, not
// by the TypeScript build, so this stays dependency-free.
const DEFAULT_TEST_URL = "postgresql://med:med@localhost:5432/med_test?schema=public";

function testDatabaseUrl(): string {
  const candidate = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_URL;
  const database = new URL(candidate).pathname.replace(/^\//, "");

  if (!database.includes("test")) {
    throw new Error(`Refusing to test against "${database}": the name must contain "test".`);
  }

  return candidate;
}

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["test/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // The e2e tests share one database and truncate it between files.
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testDatabaseUrl(),
      JWT_ACCESS_SECRET: "test-only-access-secret-with-at-least-32-characters",
      ACCESS_TOKEN_TTL_SECONDS: "900",
    },
  },
});
