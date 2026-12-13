import { API_PREFIX } from "@med/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashRefreshToken } from "../src/auth/token.service.js";
import {
  bearer,
  createTestApp,
  registerUser,
  resetDatabase,
  type TestContext,
} from "./helpers/db.js";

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

describe("POST /auth/register", () => {
  it("creates an account and returns tokens without the password hash", async () => {
    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/register`)
      .send({
        email: "  New@Example.com ",
        password: "a-long-password",
        name: "New User",
        timezone: "Europe/Berlin",
      })
      .expect(201);

    expect(response.body.user).toMatchObject({
      email: "new@example.com",
      name: "New User",
      timezone: "Europe/Berlin",
    });
    expect(response.body.user).not.toHaveProperty("passwordHash");
    expect(response.body.tokens).toMatchObject({ tokenType: "Bearer", expiresIn: 900 });
    expect(response.body.tokens.accessToken).toEqual(expect.any(String));
    expect(response.body.tokens.refreshToken).toEqual(expect.any(String));
  });

  it("stores only a hash of the refresh token", async () => {
    const auth = await registerUser(ctx.app);

    const rows = await ctx.prisma.refreshToken.findMany({ where: { userId: auth.user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).not.toBe(auth.tokens.refreshToken);
    expect(rows[0]?.tokenHash).toBe(hashRefreshToken(auth.tokens.refreshToken));
    expect(rows[0]?.revokedAt).toBeNull();
  });

  it("rejects a duplicate email", async () => {
    const first = await registerUser(ctx.app, { email: "dup@example.com" });

    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/register`)
      .send({
        email: first.user.email,
        password: "another-long-password",
        name: "Other",
        timezone: "UTC",
      })
      .expect(409);

    expect(response.body).toMatchObject({ code: "EMAIL_TAKEN" });
  });

  it("returns the validation error shape for bad input", async () => {
    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/register`)
      .send({ email: "not-an-email", password: "short", name: "", timezone: "Mars/Base" })
      .expect(400);

    expect(response.body.code).toBe("VALIDATION_ERROR");
    expect(response.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "email" })]),
    );
  });
});

describe("POST /auth/login", () => {
  it("returns tokens for correct credentials", async () => {
    const auth = await registerUser(ctx.app, { email: "login@example.com" });

    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: "LOGIN@example.com", password: "a-long-password" })
      .expect(200);

    expect(response.body.user.id).toBe(auth.user.id);
    expect(response.body.tokens.refreshToken).not.toBe(auth.tokens.refreshToken);
  });

  it("rejects a wrong password with a generic message", async () => {
    await registerUser(ctx.app, { email: "wrong@example.com" });

    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: "wrong@example.com", password: "not-the-password" })
      .expect(401);

    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(response.body.message).toBe("Invalid email or password");
  });

  it("rejects an unknown email with the same response", async () => {
    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: "nobody@example.com", password: "not-the-password" })
      .expect(401);

    expect(response.body).toMatchObject({ code: "INVALID_CREDENTIALS" });
  });
});

describe("POST /auth/refresh", () => {
  it("rotates the refresh token", async () => {
    const auth = await registerUser(ctx.app);

    const refreshed = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .send({ refreshToken: auth.tokens.refreshToken })
      .expect(200);

    expect(refreshed.body.tokens.refreshToken).not.toBe(auth.tokens.refreshToken);
    expect(refreshed.body.user.id).toBe(auth.user.id);
  });

  it("revokes every session when a rotated token is replayed", async () => {
    const auth = await registerUser(ctx.app);

    const rotated = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .send({ refreshToken: auth.tokens.refreshToken })
      .expect(200);

    // Replaying the old token: assume theft.
    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .send({ refreshToken: auth.tokens.refreshToken })
      .expect(401);

    // The token issued by the rotation must be dead too.
    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .send({ refreshToken: rotated.body.tokens.refreshToken })
      .expect(401);

    const active = await ctx.prisma.refreshToken.count({
      where: { userId: auth.user.id, revokedAt: null },
    });
    expect(active).toBe(0);
  });

  it("rejects a malformed token", async () => {
    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .send({ refreshToken: "x".repeat(40) })
      .expect(401);
  });
});

describe("POST /auth/logout", () => {
  it("revokes the presented refresh token and is idempotent", async () => {
    const auth = await registerUser(ctx.app);

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/logout`)
      .send({ refreshToken: auth.tokens.refreshToken })
      .expect(204);

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/logout`)
      .send({ refreshToken: auth.tokens.refreshToken })
      .expect(204);

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .send({ refreshToken: auth.tokens.refreshToken })
      .expect(401);
  });
});

describe("access token handling", () => {
  it("rejects a request without a token", async () => {
    await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/me`).expect(401);
  });

  it("rejects a malformed token", async () => {
    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/me`)
      .set("Authorization", bearer("not-a-jwt"))
      .expect(401);
  });

  it("rejects a token signed with another secret", async () => {
    const auth = await registerUser(ctx.app);
    const tampered = `${auth.tokens.accessToken.slice(0, -3)}abc`;

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/me`)
      .set("Authorization", bearer(tampered))
      .expect(401);
  });
});
