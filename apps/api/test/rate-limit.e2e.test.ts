import { API_PREFIX } from "@med/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, registerUser, resetDatabase, type TestContext } from "./helpers/db.js";

// This file opts back into throttling; every other e2e file runs without it so
// that a minute of account setup does not exhaust the auth budget.

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp({ rateLimit: true });
});

afterAll(async () => {
  await ctx.close();
});

describe("rate limits", () => {
  it("blocks the eleventh login in a minute", async () => {
    await resetDatabase(ctx.prisma);
    await registerUser(ctx.app, {
      email: "rate-limit@example.com",
      password: "a-long-password",
    });

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await request(ctx.app.getHttpServer())
        .post(`${API_PREFIX}/auth/login`)
        .send({ email: "rate-limit@example.com", password: "wrong-password" })
        .expect(401);
    }

    const blocked = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: "rate-limit@example.com", password: "wrong-password" })
      .expect(429);

    expect(blocked.body).toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });

  it("blocks the thirteenth upload in a minute", async () => {
    await resetDatabase(ctx.prisma);
    const auth = await registerUser(ctx.app, {
      email: "upload-limit@example.com",
      password: "a-long-password",
    });

    for (let attempt = 1; attempt <= 12; attempt += 1) {
      const response = await request(ctx.app.getHttpServer())
        .post(`${API_PREFIX}/scans`)
        .set("Authorization", `Bearer ${auth.tokens.accessToken}`);
      expect(response.status).not.toBe(429);
    }

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/scans`)
      .set("Authorization", `Bearer ${auth.tokens.accessToken}`)
      .expect(429);
  });
});
