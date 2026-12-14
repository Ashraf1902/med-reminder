import { describe, expect, it } from "vitest";
import { EnvValidationError, loadEnv } from "./env.js";

describe("loadEnv", () => {
  it("applies development defaults for an empty environment", () => {
    const env = loadEnv({});

    expect(env.NODE_ENV).toBe("development");
    expect(env.API_PORT).toBe(4000);
    expect(env.OCR_SERVICE_TIMEOUT_MS).toBe(20000);
  });

  it("accepts overrides and coerces numeric values", () => {
    const env = loadEnv({ NODE_ENV: "test", API_PORT: "4123" });

    expect(env.NODE_ENV).toBe("test");
    expect(env.API_PORT).toBe(4123);
  });

  it("rejects an out-of-range port", () => {
    expect(() => loadEnv({ API_PORT: "70000" })).toThrow(EnvValidationError);
  });

  it("rejects an invalid URL", () => {
    expect(() => loadEnv({ WEB_ORIGIN: "not-a-url" })).toThrow(EnvValidationError);
  });

  it("accepts a comma-separated origin list", () => {
    const env = loadEnv({
      WEB_ORIGIN: "http://localhost:3000, http://localhost:3111",
    });

    expect(env.WEB_ORIGIN).toEqual(["http://localhost:3000", "http://localhost:3111"]);
  });

  it("parses boolean switches and treats an empty tracking URL as unset", () => {
    const env = loadEnv({
      RATE_LIMIT_ENABLED: "false",
      TRUST_PROXY: "1",
      ERROR_TRACKING_URL: "",
    });

    expect(env.RATE_LIMIT_ENABLED).toBe(false);
    expect(env.TRUST_PROXY).toBe(true);
    expect(env.ERROR_TRACKING_URL).toBeUndefined();
  });

  it("rejects a malformed error tracking URL", () => {
    expect(() => loadEnv({ ERROR_TRACKING_URL: "not-a-url" })).toThrow(EnvValidationError);
  });

  it("never includes secret values in the error message", () => {
    try {
      loadEnv({ API_PORT: "abc" });
      expect.unreachable("expected loadEnv to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      expect((error as EnvValidationError).message).not.toContain("abc");
    }
  });
});
