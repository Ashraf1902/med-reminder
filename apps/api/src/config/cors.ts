/**
 * Methods the browser app may call cross-origin. The schedule route uses PUT;
 * leaving it out makes the preflight fail only in a real browser, never in the
 * API test client, so main.ts and the test app share this list.
 */
export const CORS_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
