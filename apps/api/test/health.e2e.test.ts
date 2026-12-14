import { API_PREFIX, readinessResponseSchema } from "@med/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers/db.js";

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
});

afterAll(async () => {
  await ctx.close();
});

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("health endpoints", () => {
  it("answers liveness without touching the database", async () => {
    const response = await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/health`).expect(200);

    expect(response.body).toMatchObject({ status: "ok", service: "api" });
    expect(response.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it("checks the database for readiness", async () => {
    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/health/ready`)
      .expect(200);

    expect(readinessResponseSchema.parse(response.body).status).toBe("ok");
    expect(response.headers["cache-control"]).toBe("no-store");
  });
});

describe("request correlation", () => {
  it("generates a request id and echoes it in the response", async () => {
    const response = await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/health`).expect(200);

    expect(response.headers["x-request-id"]).toMatch(uuid);
  });

  it("keeps a well-formed caller request id", async () => {
    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/health`)
      .set("X-Request-Id", "support-case-1234")
      .expect(200);

    expect(response.headers["x-request-id"]).toBe("support-case-1234");
  });

  it("replaces an unsafe caller request id", async () => {
    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/health`)
      .set("X-Request-Id", "bad id with spaces")
      .expect(200);

    expect(response.headers["x-request-id"]).toMatch(uuid);
  });

  it("includes the request id in error responses", async () => {
    const response = await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/me`).expect(401);

    expect(response.body.requestId).toBe(response.headers["x-request-id"]);
  });
});

describe("security headers", () => {
  it("sets baseline headers on API responses", async () => {
    const response = await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/health`).expect(200);

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBeDefined();
    expect(response.headers["referrer-policy"]).toBeDefined();
    expect(response.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(response.headers["cache-control"]).toBe("no-store");
    // HSTS is production-only; a dev/test localhost must not cache a redirect.
    expect(response.headers["strict-transport-security"]).toBeUndefined();
  });
});
