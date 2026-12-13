import type { z } from "zod";

/** First message per top-level field, for form rendering. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : "form";
    if (!result[key]) {
      result[key] = issue.message;
    }
  }
  return result;
}
