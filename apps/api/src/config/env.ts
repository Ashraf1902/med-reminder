import { z } from "zod";

export const ENV = Symbol("ENV");

const DEV_ACCESS_SECRET = "dev-only-insecure-access-secret-change-me-please";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z
    .string()
    .min(1)
    .default("http://localhost:3000")
    // A comma-separated allow-list: the dashboard and the Expo web preview.
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url()).min(1)),
  DATABASE_URL: z.string().min(1).default("postgresql://med:med@localhost:5432/med?schema=public"),
  OCR_SERVICE_URL: z.url().default("http://localhost:8000"),
  OCR_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
  SCAN_STORAGE_DIR: z.string().min(1).default("./.data/scans"),
  SCAN_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  DOSE_MISS_GRACE_MINUTES: z.coerce.number().int().positive().default(120),
  JWT_ACCESS_SECRET: z.string().min(32).default(DEV_ACCESS_SECRET),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /** Per-IP request limits. Disabled only by the test helper and load tests. */
  RATE_LIMIT_ENABLED: z.stringbool().default(true),
  /** Trust the first proxy hop so rate limits use the real client address. */
  TRUST_PROXY: z.stringbool().default(false),
  /** Optional HTTPS endpoint for scrubbed error events. */
  ERROR_TRACKING_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional(),
  ),
  ERROR_TRACKING_TIMEOUT_MS: z.coerce.number().int().positive().max(10000).default(2000),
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

  const env = result.data;

  if (env.NODE_ENV === "production") {
    if (env.JWT_ACCESS_SECRET === DEV_ACCESS_SECRET) {
      throw new EnvValidationError(["JWT_ACCESS_SECRET: the development default is not allowed"]);
    }
    if (!source.DATABASE_URL) {
      throw new EnvValidationError(["DATABASE_URL: required in production"]);
    }
  }

  return env;
}
