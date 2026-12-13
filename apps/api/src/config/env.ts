import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1).default("postgresql://med:med@localhost:5432/med?schema=public"),
  OCR_SERVICE_URL: z.url().default("http://localhost:8000"),
  OCR_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
  DOSE_MISS_GRACE_MINUTES: z.coerce.number().int().positive().default(120),
});

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid environment: ${issues.join("; ")}`);
    this.name = "EnvValidationError";
  }
}

/** Parses and validates process environment variables. Never logs values. */
export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`),
    );
  }

  return result.data;
}
