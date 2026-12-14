import { describe, expect, it } from "vitest";
import {
  emailSchema,
  passwordSchema,
  registerSchema,
  sessionResponseSchema,
  timezoneSchema,
  updateMeSchema,
} from "./auth.js";

describe("emailSchema", () => {
  it("trims and lowercases a valid address", () => {
    expect(emailSchema.parse("  User@Example.COM ")).toBe("user@example.com");
  });

  it("rejects a malformed address", () => {
    expect(emailSchema.safeParse("not-an-email").success).toBe(false);
  });
});

describe("passwordSchema", () => {
  it("accepts a password of at least 10 characters", () => {
    expect(passwordSchema.parse("correct-horse")).toBe("correct-horse");
  });

  it("rejects a short password", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
  });

  it("rejects an over-long password", () => {
    expect(passwordSchema.safeParse("a".repeat(129)).success).toBe(false);
  });
});

describe("timezoneSchema", () => {
  it("accepts an IANA zone", () => {
    expect(timezoneSchema.parse("Africa/Cairo")).toBe("Africa/Cairo");
  });

  it("rejects an unknown zone", () => {
    expect(timezoneSchema.safeParse("Mars/Olympus").success).toBe(false);
  });
});

describe("registerSchema", () => {
  it("accepts a complete payload and normalises the email", () => {
    const value = registerSchema.parse({
      email: "  Test@Example.com ",
      password: "a-long-password",
      name: "  Sample User  ",
      timezone: "Europe/Berlin",
    });

    expect(value).toEqual({
      email: "test@example.com",
      password: "a-long-password",
      name: "Sample User",
      timezone: "Europe/Berlin",
    });
  });

  it("rejects a missing name", () => {
    const result = registerSchema.safeParse({
      email: "test@example.com",
      password: "a-long-password",
      name: "   ",
      timezone: "UTC",
    });

    expect(result.success).toBe(false);
  });
});

describe("updateMeSchema", () => {
  it("rejects an empty update", () => {
    expect(updateMeSchema.safeParse({}).success).toBe(false);
  });

  it("requires the current password when setting a new one", () => {
    expect(updateMeSchema.safeParse({ newPassword: "a-long-password" }).success).toBe(false);
  });

  it("accepts a name-only update", () => {
    expect(updateMeSchema.parse({ name: "New Name" })).toEqual({ name: "New Name" });
  });
});

describe("sessionResponseSchema", () => {
  it("accepts a browser session without tokens", () => {
    const parsed = sessionResponseSchema.parse({
      user: {
        id: "user-1",
        email: "user@example.com",
        name: "Sample User",
        timezone: "UTC",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    });

    expect(parsed.user.email).toBe("user@example.com");
    expect(parsed).not.toHaveProperty("tokens");
  });

  it("rejects a response without a user", () => {
    expect(sessionResponseSchema.safeParse({ tokens: {} }).success).toBe(false);
  });
});
