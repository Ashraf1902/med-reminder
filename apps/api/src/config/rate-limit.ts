/**
 * Per-IP limits. The global window covers normal dashboard use; auth and
 * uploads get tighter budgets because they are the expensive or abusable
 * routes. Values are deliberately fixed in code so a deployment cannot
 * accidentally ship without throttling by forgetting an environment variable;
 * `RATE_LIMIT_ENABLED` is the single test/load-test escape hatch.
 */
export const RATE_LIMIT_WINDOW_MS = 60_000;

export const GLOBAL_RATE_LIMIT = 300;
export const AUTH_RATE_LIMIT = 10;
export const UPLOAD_RATE_LIMIT = 12;

export const AUTH_THROTTLE = {
  default: { limit: AUTH_RATE_LIMIT, ttl: RATE_LIMIT_WINDOW_MS },
} as const;

export const UPLOAD_THROTTLE = {
  default: { limit: UPLOAD_RATE_LIMIT, ttl: RATE_LIMIT_WINDOW_MS },
} as const;
