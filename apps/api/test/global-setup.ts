import { spawnSync } from "node:child_process";
import { resolveTestDatabaseUrl } from "./helpers/env.js";

/** Applies the committed migrations to the test database before the suite runs. */
export default function setup(): void {
  const databaseUrl = resolveTestDatabaseUrl();

  const result = spawnSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.status !== 0) {
    throw new Error("prisma migrate deploy failed for the test database");
  }
}
