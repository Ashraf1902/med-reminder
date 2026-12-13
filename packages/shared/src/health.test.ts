import { describe, expect, it } from "vitest";
import { errorResponseSchema, healthResponseSchema } from "./health.js";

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
});
