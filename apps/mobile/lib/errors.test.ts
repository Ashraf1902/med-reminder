import { describe, expect, it } from "vitest";
import { ApiError, SessionExpiredError } from "./api-client";
import { describeError } from "./errors";

describe("describeError", () => {
  it("turns transport failures into advice", () => {
    expect(describeError(new ApiError(0, "NETWORK", "nope"))).toContain("connection");
    expect(describeError(new ApiError(0, "TIMEOUT", "slow"))).toContain("too long");
    expect(describeError(new ApiError(413, "FILE_TOO_LARGE", "big"))).toContain("8 MB");
  });

  it("uses the API message for validation and unknown codes", () => {
    expect(describeError(new ApiError(400, "VALIDATION_ERROR", "Name is required"))).toBe(
      "Name is required",
    );
    expect(describeError(new ApiError(500, "HTTP_ERROR", "Request failed (500)."))).toBe(
      "Request failed (500).",
    );
  });

  it("explains an ended session", () => {
    expect(describeError(new SessionExpiredError())).toContain("Sign in again");
  });

  it("falls back for anything else", () => {
    expect(describeError(new Error("boom"), "Custom fallback")).toBe("Custom fallback");
    expect(describeError(null)).toContain("Something went wrong");
  });
});
