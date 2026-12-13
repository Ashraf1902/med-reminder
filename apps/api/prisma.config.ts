import { fileURLToPath } from "node:url";
import { config as loadEnvFile } from "dotenv";
import { defineConfig } from "prisma/config";

// Prisma 7 does not read .env files by itself. Load the repo root .env for local commands;
// real environment variables always win (dotenv does not overwrite existing values).
loadEnvFile({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // process.env (not env()) so `prisma generate` works without a database URL.
    url: process.env.DATABASE_URL ?? "",
  },
});
