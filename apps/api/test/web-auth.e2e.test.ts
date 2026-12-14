import { API_PREFIX, type PublicUser } from "@med/shared";
import request, { type Response as SupertestResponse } from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashRefreshToken } from "../src/auth/token.service.js";
import { createTestApp, registerUser, resetDatabase, type TestContext } from "./helpers/db.js";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "a-long-password";

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
});

afterAll(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await resetDatabase(ctx.prisma);
});

function setCookieHeaders(response: SupertestResponse): string[] {
  const header = response.headers["set-cookie"] as string[] | string | undefined;
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? header : [header];
}

function cookieValue(cookies: string[], name: string): string | undefined {
  for (const cookie of cookies) {
    if (cookie.startsWith(`${name}=`)) {
      return cookie.slice(name.length + 1).split(";")[0];
    }
  }
  return undefined;
}

function findCookie(cookies: string[], name: string): string {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  if (!cookie) {
    throw new Error(`missing ${name} cookie`);
  }
  return cookie;
}

async function loginThroughWeb(email: string) {
  const agent = request.agent(ctx.app.getHttpServer());
  const response = await agent
    .post(`${API_PREFIX}/auth/web/login`)
    .set("Origin", ORIGIN)
    .send({ email, password: PASSWORD })
    .expect(200);
  const cookies = setCookieHeaders(response);
  const csrf = cookieValue(cookies, "med_csrf");
  if (!csrf) {
    throw new Error("missing CSRF cookie");
  }
  return { agent, response, cookies, csrf };
}

describe("POST /auth/web/login", () => {
  it("sets httpOnly session cookies and never returns tokens", async () => {
    const auth = await registerUser(ctx.app, {
      email: "web-login@example.com",
      password: PASSWORD,
    });
    const { response, cookies } = await loginThroughWeb(auth.user.email);

    const body = response.body as { user: PublicUser; tokens?: unknown };
    expect(body.user.email).toBe(auth.user.email);
    expect(body).not.toHaveProperty("tokens");

    const access = findCookie(cookies, "med_access");
    expect(access).toContain("HttpOnly");
    expect(access).toContain("SameSite=Lax");
    expect(access).toContain("Path=/api/v1");
    expect(access).toContain("Max-Age=900");

    const refresh = findCookie(cookies, "med_refresh");
    expect(refresh).toContain("HttpOnly");
    expect(refresh).toContain("Path=/api/v1/auth");

    const csrf = findCookie(cookies, "med_csrf");
    expect(csrf).not.toContain("HttpOnly");
    expect(csrf).toContain("Path=/");
  });

  it("requires a configured browser origin", async () => {
    await registerUser(ctx.app, {
      email: "web-origin@example.com",
      password: PASSWORD,
    });

    const missing = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/web/login`)
      .send({ email: "web-origin@example.com", password: PASSWORD })
      .expect(403);
    expect(missing.body).toMatchObject({ code: "ORIGIN_NOT_ALLOWED" });

    const foreign = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/web/login`)
      .set("Origin", "https://evil.example")
      .send({ email: "web-origin@example.com", password: PASSWORD })
      .expect(403);
    expect(foreign.body).toMatchObject({ code: "ORIGIN_NOT_ALLOWED" });
  });
});

describe("cookie-authenticated requests", () => {
  it("reads the access cookie and rejects a cookie mutation without CSRF", async () => {
    const auth = await registerUser(ctx.app, {
      email: "web-me@example.com",
      password: PASSWORD,
    });
    const { agent, csrf } = await loginThroughWeb(auth.user.email);

    const me = await agent.get(`${API_PREFIX}/me`).expect(200);
    expect((me.body as PublicUser).id).toBe(auth.user.id);

    const noToken = await agent
      .patch(`${API_PREFIX}/me`)
      .set("Origin", ORIGIN)
      .send({ name: "Renamed" })
      .expect(403);
    expect(noToken.body).toMatchObject({ code: "CSRF_FAILED" });

    const wrongToken = await agent
      .patch(`${API_PREFIX}/me`)
      .set("Origin", ORIGIN)
      .set("X-CSRF-Token", "not-the-cookie-value")
      .send({ name: "Renamed" })
      .expect(403);
    expect(wrongToken.body).toMatchObject({ code: "CSRF_FAILED" });

    const renamed = await agent
      .patch(`${API_PREFIX}/me`)
      .set("Origin", ORIGIN)
      .set("X-CSRF-Token", csrf)
      .send({ name: "Renamed" })
      .expect(200);
    expect((renamed.body as PublicUser).name).toBe("Renamed");
  });

  it("does not apply CSRF to bearer clients", async () => {
    const auth = await registerUser(ctx.app, {
      email: "bearer-still-works@example.com",
      password: PASSWORD,
    });

    await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/me`)
      .set("Authorization", `Bearer ${auth.tokens.accessToken}`)
      .send({ name: "Bearer Renamed" })
      .expect(200);
  });
});

describe("POST /auth/web/refresh", () => {
  it("rotates the refresh cookie and revokes a replayed token", async () => {
    const auth = await registerUser(ctx.app, {
      email: "web-refresh@example.com",
      password: PASSWORD,
    });
    const { agent, cookies, csrf } = await loginThroughWeb(auth.user.email);
    const oldRefresh = cookieValue(cookies, "med_refresh");
    expect(oldRefresh).toBeDefined();

    const refreshed = await agent
      .post(`${API_PREFIX}/auth/web/refresh`)
      .set("Origin", ORIGIN)
      .set("X-CSRF-Token", csrf)
      .expect(200);
    const nextCookies = setCookieHeaders(refreshed);
    const newRefresh = cookieValue(nextCookies, "med_refresh");
    const newCsrf = cookieValue(nextCookies, "med_csrf");
    expect(newRefresh).toBeDefined();
    expect(newRefresh).not.toBe(oldRefresh);
    expect(newCsrf).toBeDefined();

    const oldRow = await ctx.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(oldRefresh ?? "") },
    });
    expect(oldRow?.revokedAt).not.toBeNull();

    await agent.get(`${API_PREFIX}/me`).expect(200);

    // Replaying the rotated token revokes the whole family, as with the native
    // refresh endpoint.
    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/web/refresh`)
      .set("Origin", ORIGIN)
      .set("Cookie", `med_refresh=${oldRefresh}; med_csrf=${newCsrf}`)
      .set("X-CSRF-Token", newCsrf ?? "")
      .expect(401);

    const rows = await ctx.prisma.refreshToken.findMany({ where: { userId: auth.user.id } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
  });

  it("rejects refresh without the CSRF header", async () => {
    const auth = await registerUser(ctx.app, {
      email: "web-refresh-csrf@example.com",
      password: PASSWORD,
    });
    const { agent } = await loginThroughWeb(auth.user.email);

    await agent.post(`${API_PREFIX}/auth/web/refresh`).set("Origin", ORIGIN).expect(403);
  });
});

describe("POST /auth/web/logout", () => {
  it("revokes the refresh token and clears every cookie", async () => {
    const auth = await registerUser(ctx.app, {
      email: "web-logout@example.com",
      password: PASSWORD,
    });
    const { agent, csrf, cookies } = await loginThroughWeb(auth.user.email);
    const refresh = cookieValue(cookies, "med_refresh");

    const response = await agent
      .post(`${API_PREFIX}/auth/web/logout`)
      .set("Origin", ORIGIN)
      .set("X-CSRF-Token", csrf)
      .expect(204);

    const cleared = setCookieHeaders(response);
    expect(cleared).toHaveLength(3);
    for (const cookie of cleared) {
      expect(cookie).toContain("Max-Age=0");
    }

    const row = await ctx.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(refresh ?? "") },
    });
    expect(row?.revokedAt).not.toBeNull();

    await agent
      .post(`${API_PREFIX}/auth/web/refresh`)
      .set("Origin", ORIGIN)
      .set("X-CSRF-Token", csrf)
      .expect(401);
  });
});
