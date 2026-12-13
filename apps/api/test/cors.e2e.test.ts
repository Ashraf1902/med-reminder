import { API_PREFIX } from "@med/shared";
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

describe("CORS preflight", () => {
  it("allows the PUT used by the schedule route", async () => {
    const response = await request(ctx.app.getHttpServer())
      .options(`${API_PREFIX}/medicines/any/schedule`)
      .set("Origin", "http://localhost:3000")
      .set("Access-Control-Request-Method", "PUT")
      .expect(204);

    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(response.headers["access-control-allow-methods"]).toContain("PUT");
    expect(response.headers["access-control-allow-methods"]).toContain("POST");
  });
});
