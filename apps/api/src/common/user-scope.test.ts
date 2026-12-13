import { describe, expect, it } from "vitest";
import { UserScope } from "./user-scope.js";

describe("UserScope", () => {
  it("rejects an empty user id", () => {
    expect(() => new UserScope("")).toThrow(/authenticated user id/);
  });

  it("merges the owner id into a filter", () => {
    expect(new UserScope("user-a").where({ deletedAt: null })).toEqual({
      deletedAt: null,
      userId: "user-a",
    });
  });

  it("refuses a filter that already names a user", () => {
    expect(() => new UserScope("user-a").where({ userId: "user-b" })).toThrow(/Do not pass userId/);
  });

  it("reports a row owned by another user as not found", () => {
    const scope = new UserScope("user-a");
    expect(() => scope.assertOwns({ userId: "user-b" })).toThrow(/Not found/);
    expect(() => scope.assertOwns(null)).toThrow(/Not found/);
  });

  it("accepts a row owned by the scoped user", () => {
    const scope = new UserScope("user-a");
    expect(() => scope.assertOwns({ userId: "user-a" })).not.toThrow();
    expect(scope.owns({ userId: "user-a" })).toBe(true);
    expect(scope.owns({ userId: "user-b" })).toBe(false);
  });
});
