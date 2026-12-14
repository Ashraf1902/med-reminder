import { describe, expect, it } from "vitest";
import { errorResponseSchema, healthResponseSchema, readinessResponseSchema } from "./health.js";

describe("healthResponseSchema", () => {
  it("accepts a valid health response", () => {
    const value = {
      status: "ok",
      service: "api",
      version: "0.0.0",
      uptimeSeconds: 12.5,
    };

    expect(healthResponseSchema.parse(value)).toEqual(value);
  });

  it("rejects an unknown status", () => {
    const result = healthResponseSchema.safeParse({
      status: "degraded",
      service: "api",
      version: "0.0.0",
      uptimeSeconds: 1,
    });

    expect(result.success).toBe(false);
  });

  it("rejects a negative uptime", () => {
    const result = healthResponseSchema.safeParse({
      status: "ok",
      service: "api",
      version: "0.0.0",
      uptimeSeconds: -1,
    });

    expect(result.success).toBe(false);
  });
});

describe("readinessResponseSchema", () => {
  it("accepts ok and unavailable", () => {
    const base = { service: "api", version: "0.0.0", uptimeSeconds: 1 };
    expect(readinessResponseSchema.parse({ ...base, status: "ok" }).status).toBe("ok");
    expect(readinessResponseSchema.parse({ ...base, status: "unavailable" }).status).toBe(
      "unavailable",
    );
  });

  it("rejects any other status", () => {
    expect(
      readinessResponseSchema.safeParse({
        status: "degraded",
        service: "api",
        version: "0.0.0",
        uptimeSeconds: 1,
      }).success,
    ).toBe(false);
  });
});

describe("errorResponseSchema", () => {
  it("accepts an error without details", () => {
    expect(errorResponseSchema.parse({ code: "NOT_FOUND", message: "Not found" })).toEqual({
      code: "NOT_FOUND",
      message: "Not found",
    });
  });

  it("rejects an empty message", () => {
    expect(errorResponseSchema.safeParse({ code: "NOT_FOUND", message: "" }).success).toBe(false);
  });

  it("carries an optional request id for support", () => {
    const parsed = errorResponseSchema.parse({
      code: "NOT_FOUND",
      message: "Not found",
      requestId: "8f0f0f7c-6a0f-4f11-9b45-0f4f8b0a1a3e",
    });

    expect(parsed.requestId).toBe("8f0f0f7c-6a0f-4f11-9b45-0f4f8b0a1a3e");
  });
});
