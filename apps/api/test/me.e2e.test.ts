import { API_PREFIX } from "@med/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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

describe("GET /me", () => {
  it("returns the authenticated profile", async () => {
    const auth = await registerUser(ctx.app, { name: "Ada", timezone: "Europe/London" });

    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);

    expect(response.body).toEqual(auth.user);
  });
});

describe("PATCH /me", () => {
  it("updates the name and time zone", async () => {
    const auth = await registerUser(ctx.app);

    const response = await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ name: "New Name", timezone: "America/New_York" })
      .expect(200);

    expect(response.body).toMatchObject({ name: "New Name", timezone: "America/New_York" });
  });

  it("rejects an empty update", async () => {
    const auth = await registerUser(ctx.app);

    await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(400);
  });

  it("rejects a new password without the current one", async () => {
    const auth = await registerUser(ctx.app);

    await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ newPassword: "another-long-password" })
      .expect(400);
  });

  it("rejects a wrong current password", async () => {
    const auth = await registerUser(ctx.app);

    const response = await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ currentPassword: "wrong-password", newPassword: "another-long-password" })
      .expect(400);

    expect(response.body).toMatchObject({ code: "INVALID_CURRENT_PASSWORD" });
  });

  it("changes the password, revokes sessions and accepts the new password", async () => {
    const auth = await registerUser(ctx.app, { email: "change@example.com" });

    await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ currentPassword: "a-long-password", newPassword: "the-new-password" })
      .expect(200);

    // Every refresh token issued before the change is dead.
    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/refresh`)
      .send({ refreshToken: auth.tokens.refreshToken })
      .expect(401);

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: "change@example.com", password: "a-long-password" })
      .expect(401);

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/auth/login`)
      .send({ email: "change@example.com", password: "the-new-password" })
      .expect(200);
  });
});

describe("DELETE /me", () => {
  it("deletes the account and cascades its rows", async () => {
    const auth = await registerUser(ctx.app);

    await request(ctx.app.getHttpServer())
      .delete(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(204);

    expect(await ctx.prisma.user.count({ where: { id: auth.user.id } })).toBe(0);
    expect(await ctx.prisma.refreshToken.count({ where: { userId: auth.user.id } })).toBe(0);

    // The access token is still cryptographically valid, but the user is gone.
    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/me`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(404);
  });

  it("requires authentication", async () => {
    await request(ctx.app.getHttpServer()).delete(`${API_PREFIX}/me`).expect(401);
  });
});
