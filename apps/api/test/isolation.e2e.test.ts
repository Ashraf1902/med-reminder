import { API_PREFIX } from "@med/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UserScope } from "../src/common/user-scope.js";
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

/** Creates a medicine with a schedule and one dose for the given user. */
async function seedUserData(userId: string, name: string) {
  const medicine = await ctx.prisma.medicine.create({
    data: {
      userId,
      name,
      strength: "500 mg",
      form: "tablet",
      schedules: {
        create: {
          timesOfDay: ["08:00"],
          daysOfWeek: [],
          startDate: new Date("2026-12-13T00:00:00.000Z"),
          doseText: "1 tablet",
        },
      },
    },
    include: { schedules: true },
  });

  const schedule = medicine.schedules[0];
  if (!schedule) {
    throw new Error("seed failed: no schedule created");
  }

  await ctx.prisma.doseEvent.create({
    data: {
      userId,
      medicineId: medicine.id,
      scheduleId: schedule.id,
      scheduledAt: new Date("2026-12-13T08:00:00.000Z"),
    },
  });

  return { medicine, schedule };
}

describe("user isolation", () => {
  it("never returns another user's profile from /me", async () => {
    const a = await registerUser(ctx.app, { email: "a@example.com", name: "User A" });
    const b = await registerUser(ctx.app, { email: "b@example.com", name: "User B" });

    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/me`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(200);

    expect(response.body.id).toBe(a.user.id);
    expect(response.body.id).not.toBe(b.user.id);
  });

  it("does not expose a route that addresses another user by id", async () => {
    const a = await registerUser(ctx.app, { email: "route-a@example.com" });
    const b = await registerUser(ctx.app, { email: "route-b@example.com" });

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/users/${b.user.id}`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(404);
  });

  it("only updates the authenticated account", async () => {
    const a = await registerUser(ctx.app, { email: "patch-a@example.com", name: "User A" });
    const b = await registerUser(ctx.app, { email: "patch-b@example.com", name: "User B" });

    await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/me`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .send({ name: "Renamed A" })
      .expect(200);

    const bAfter = await ctx.prisma.user.findUniqueOrThrow({ where: { id: b.user.id } });
    expect(bAfter.name).toBe("User B");
  });

  it("deletes only the authenticated account and its data", async () => {
    const a = await registerUser(ctx.app, { email: "delete-a@example.com" });
    const b = await registerUser(ctx.app, { email: "delete-b@example.com" });
    await seedUserData(b.user.id, "B medicine");

    await request(ctx.app.getHttpServer())
      .delete(`${API_PREFIX}/me`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(204);

    expect(await ctx.prisma.user.count({ where: { id: b.user.id } })).toBe(1);
    expect(await ctx.prisma.medicine.count({ where: { userId: b.user.id } })).toBe(1);

    // Deleting A does not touch B's session.
    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/me`)
      .set("Authorization", bearer(b.tokens.accessToken))
      .expect(200);
  });

  it("scopes medicine and dose queries to the owner", async () => {
    const a = await registerUser(ctx.app, { email: "scope-a@example.com" });
    const b = await registerUser(ctx.app, { email: "scope-b@example.com" });
    await seedUserData(a.user.id, "A medicine");
    const bData = await seedUserData(b.user.id, "B medicine");

    const scopeA = new UserScope(a.user.id);

    const medicines = await ctx.prisma.medicine.findMany({ where: scopeA.where({}) });
    expect(medicines.map((row) => row.name)).toEqual(["A medicine"]);

    const doses = await ctx.prisma.doseEvent.findMany({ where: scopeA.where({}) });
    expect(doses.every((row) => row.userId === a.user.id)).toBe(true);

    const direct = await ctx.prisma.medicine.findUnique({
      where: { id: bData.medicine.id },
    });
    expect(() => scopeA.assertOwns(direct)).toThrow(/Not found/);

    const scoped = await ctx.prisma.medicine.findFirst({
      where: scopeA.where({ id: bData.medicine.id }),
    });
    expect(scoped).toBeNull();
  });
});
