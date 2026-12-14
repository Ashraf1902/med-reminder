import { describe, expect, it } from "vitest";
import { parseCookieHeader, readCookie, serializeCookie } from "./cookies.js";

describe("parseCookieHeader", () => {
  it("reads every cookie and decodes values", () => {
    const cookies = parseCookieHeader("med_access=a%20b; med_csrf=xyz; other=1");

    expect(cookies.get("med_access")).toBe("a b");
    expect(cookies.get("med_csrf")).toBe("xyz");
    expect(readCookie({ headers: { cookie: "a=1; b=2" } }, "b")).toBe("2");
  });

  it("keeps the first duplicate, like browsers do", () => {
    expect(parseCookieHeader("a=first; a=second").get("a")).toBe("first");
  });

  it("ignores malformed segments and a missing header", () => {
    expect(parseCookieHeader(undefined).size).toBe(0);
    expect(parseCookieHeader("=empty; nope; good=yes").get("good")).toBe("yes");
  });
});

describe("serializeCookie", () => {
  it("emits httpOnly, same-site and secure attributes", () => {
    const value = serializeCookie("med_access", "token", {
      maxAgeSeconds: 900,
      path: "/api/v1",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
    });

    expect(value).toBe(
      "med_access=token; Path=/api/v1; Max-Age=900; SameSite=Lax; HttpOnly; Secure",
    );
  });

  it("clears a cookie with max-age zero", () => {
    const value = serializeCookie("med_csrf", "", {
      maxAgeSeconds: 0,
      path: "/",
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    });

    expect(value).toContain("Max-Age=0");
    expect(value).not.toContain("HttpOnly");
  });
});
