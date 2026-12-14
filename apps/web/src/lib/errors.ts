import { ApiError, SessionExpiredError } from "./api";

/** A user-facing sentence for any thrown value; never includes server internals. */
export function describeError(error: unknown, fallback: string): string {
  if (error instanceof SessionExpiredError) {
    return "Your session expired. Sign in again.";
  }
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return "Can't reach the server. Check your connection and try again.";
    }
    return error.message;
  }
  return fallback;
}

/**
 * Turns the API's `details` list into field errors. The API only exposes
 * `{ path, message }` entries for validation failures, never the body.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) {
    return {};
  }
  const errors: Record<string, string> = {};
  for (const item of error.details) {
    if (
      typeof item === "object" &&
      item !== null &&
      "path" in item &&
      "message" in item &&
      typeof item.path === "string" &&
      typeof item.message === "string"
    ) {
      errors[item.path] = item.message;
    }
  }
  return errors;
}

/** First error message per top-level field from a failed Zod parse. */
export function zodFieldErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field === "string" && !errors[field]) {
      errors[field] = issue.message;
    }
  }
  return errors;
}

export function isSessionExpired(error: unknown): boolean {
  return error instanceof SessionExpiredError;
}
