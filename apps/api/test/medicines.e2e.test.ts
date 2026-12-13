import { API_PREFIX, type Medicine } from "@med/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DoseGenerationService } from "../src/doses/dose-generation.service.js";
import {
  bearer,
  createTestApp,
  registerUser,
  resetDatabase,
  type TestContext,
} from "./helpers/db.js";
import { addDays, isoWeekday, todayInZone } from "./helpers/dates.js";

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

async function createMedicine(
  token: string,
  body: Record<string, unknown> = {},
): Promise<Medicine> {
  const response = await request(ctx.app.getHttpServer())
    .post(`${API_PREFIX}/medicines`)
    .set("Authorization", bearer(token))
    .send({ name: "Amoxicillin", ...body })
    .expect(201);
  return response.body as Medicine;
}

function setSchedule(token: string, medicineId: string, body: Record<string, unknown>) {
  return request(ctx.app.getHttpServer())
    .put(`${API_PREFIX}/medicines/${medicineId}/schedule`)
    .set("Authorization", bearer(token))
    .send(body);
}

const baseSchedule = () => ({
  timesOfDay: ["08:00", "20:00"],
  daysOfWeek: [],
  startDate: "2020-01-01",
  doseText: "1 tablet",
});

describe("medicine authentication", () => {
  it("requires a token for every route", async () => {
    await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/medicines`).expect(401);
    await request(ctx.app.getHttpServer()).post(`${API_PREFIX}/medicines`).send({}).expect(401);
    await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/medicines/x`).expect(401);
    await request(ctx.app.getHttpServer()).patch(`${API_PREFIX}/medicines/x`).send({}).expect(401);
    await request(ctx.app.getHttpServer()).delete(`${API_PREFIX}/medicines/x`).expect(401);
    await request(ctx.app.getHttpServer())
      .put(`${API_PREFIX}/medicines/x/schedule`)
      .send({})
      .expect(401);
  });
});

describe("medicine CRUD", () => {
  it("creates, lists and reads a medicine", async () => {
    const auth = await registerUser(ctx.app);
    const created = await createMedicine(auth.tokens.accessToken, {
      strength: "500 mg",
      form: "capsule",
      notes: "with food",
    });

    expect(created).toMatchObject({
      name: "Amoxicillin",
      strength: "500 mg",
      form: "capsule",
      notes: "with food",
      active: true,
      schedule: null,
    });

    const list = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/medicines`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);
    expect(list.body.total).toBe(1);
    expect(list.body.items).toHaveLength(1);

    const read = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/medicines/${created.id}`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);
    expect(read.body.id).toBe(created.id);
  });

  it("uses nulls for absent optional fields and rejects a blank name", async () => {
    const auth = await registerUser(ctx.app);
    const created = await createMedicine(auth.tokens.accessToken);
    expect(created.strength).toBeNull();
    expect(created.form).toBeNull();
    expect(created.notes).toBeNull();

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/medicines`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ name: "   " })
      .expect(400);
  });

  it("updates fields and the active flag", async () => {
    const auth = await registerUser(ctx.app);
    const created = await createMedicine(auth.tokens.accessToken);

    const updated = await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/medicines/${created.id}`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ name: "Augmentin", strength: "875 mg", active: false })
      .expect(200);

    expect(updated.body).toMatchObject({ name: "Augmentin", strength: "875 mg", active: false });
    expect(updated.body.form).toBeNull();

    await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/medicines/${created.id}`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(400);
  });

  it("soft-deletes a medicine and keeps its history", async () => {
    const auth = await registerUser(ctx.app);
    const created = await createMedicine(auth.tokens.accessToken);
    await setSchedule(auth.tokens.accessToken, created.id, {
      ...baseSchedule(),
      timesOfDay: ["08:00"],
    }).expect(200);

    const schedule = await ctx.prisma.schedule.findFirstOrThrow({
      where: { medicineId: created.id },
    });
    const history = await ctx.prisma.doseEvent.create({
      data: {
        userId: auth.user.id,
        medicineId: created.id,
        scheduleId: schedule.id,
        scheduledAt: new Date(Date.now() - 24 * 60 * 60_000),
        status: "TAKEN",
        takenAt: new Date(Date.now() - 24 * 60 * 60_000),
      },
    });

    await request(ctx.app.getHttpServer())
      .delete(`${API_PREFIX}/medicines/${created.id}`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(204);

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/medicines/${created.id}`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(404);

    const list = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/medicines`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);
    expect(list.body.total).toBe(0);

    const row = await ctx.prisma.medicine.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.active).toBe(false);

    // Only future PENDING doses are removed; taken history stays.
    expect(await ctx.prisma.doseEvent.count({ where: { id: history.id } })).toBe(1);
    expect(
      await ctx.prisma.doseEvent.count({
        where: { medicineId: created.id, status: "PENDING", scheduledAt: { gt: new Date() } },
      }),
    ).toBe(0);
  });
});

describe("schedules and dose generation", () => {
  it("creates a schedule and fills the next 14 local days exactly once", async () => {
    const auth = await registerUser(ctx.app);
    const created = await createMedicine(auth.tokens.accessToken);

    const response = await setSchedule(auth.tokens.accessToken, created.id, baseSchedule()).expect(
      200,
    );

    const medicine = response.body as Medicine;
    expect(medicine.schedule).toMatchObject({
      timesOfDay: ["08:00", "20:00"],
      daysOfWeek: [],
      startDate: "2020-01-01",
      endDate: null,
      doseText: "1 tablet",
    });

    const doses = await ctx.prisma.doseEvent.findMany({
      where: { userId: auth.user.id },
      orderBy: { scheduledAt: "asc" },
    });
    expect(doses).toHaveLength(14 * 2);
    expect(new Set(doses.map((dose) => dose.scheduledAt.toISOString())).size).toBe(28);

    // Running generation again must not duplicate rows.
    const generation = ctx.app.get(DoseGenerationService);
    expect(await generation.generateForUser(auth.user.id)).toBe(0);
  });

  it("honours weekdays and the end date", async () => {
    const auth = await registerUser(ctx.app);
    const today = todayInZone(auth.user.timezone);

    const weekdays = await createMedicine(auth.tokens.accessToken, { name: "Weekday only" });
    await setSchedule(auth.tokens.accessToken, weekdays.id, {
      timesOfDay: ["09:00"],
      daysOfWeek: [isoWeekday(today)],
      startDate: today,
      endDate: null,
      doseText: "1 tablet",
    }).expect(200);

    const weekdayDoses = await ctx.prisma.doseEvent.findMany({
      where: { medicineId: weekdays.id },
    });
    // Two of every weekday in a 14-day window.
    expect(weekdayDoses).toHaveLength(2);

    const limited = await createMedicine(auth.tokens.accessToken, { name: "Short course" });
    await setSchedule(auth.tokens.accessToken, limited.id, {
      timesOfDay: ["12:00"],
      daysOfWeek: [],
      startDate: today,
      endDate: addDays(today, 2),
      doseText: "2 tablets",
    }).expect(200);

    expect(await ctx.prisma.doseEvent.count({ where: { medicineId: limited.id } })).toBe(3);
  });

  it("replaces future pending doses when the schedule changes but keeps history", async () => {
    const auth = await registerUser(ctx.app);
    const created = await createMedicine(auth.tokens.accessToken);
    await setSchedule(auth.tokens.accessToken, created.id, baseSchedule()).expect(200);

    const schedule = await ctx.prisma.schedule.findFirstOrThrow({
      where: { medicineId: created.id },
    });
    const taken = await ctx.prisma.doseEvent.create({
      data: {
        userId: auth.user.id,
        medicineId: created.id,
        scheduleId: schedule.id,
        scheduledAt: new Date(Date.now() - 60_000),
        status: "TAKEN",
        takenAt: new Date(),
      },
    });

    const response = await setSchedule(auth.tokens.accessToken, created.id, {
      ...baseSchedule(),
      timesOfDay: ["07:30"],
      startDate: addDays(todayInZone(auth.user.timezone), 1),
      doseText: "2 tablets",
    }).expect(200);

    expect((response.body as Medicine).schedule?.timesOfDay).toEqual(["07:30"]);
    expect((response.body as Medicine).schedule?.doseText).toBe("2 tablets");

    // The old pending rows are gone, the new times are populated, history survives.
    expect(await ctx.prisma.doseEvent.count({ where: { id: taken.id } })).toBe(1);
    const pending = await ctx.prisma.doseEvent.findMany({
      where: { userId: auth.user.id, status: "PENDING", scheduledAt: { gt: new Date() } },
      select: { scheduledAt: true },
    });
    expect(pending).toHaveLength(13);
    expect(
      pending.every(
        (dose) =>
          dose.scheduledAt.getUTCMinutes() === 30 &&
          [4, 5].includes(dose.scheduledAt.getUTCHours()),
      ),
    ).toBe(true);
    expect(await ctx.prisma.schedule.count({ where: { medicineId: created.id } })).toBe(1);
  });

  it("validates schedule input", async () => {
    const auth = await registerUser(ctx.app);
    const created = await createMedicine(auth.tokens.accessToken);

    await setSchedule(auth.tokens.accessToken, created.id, {
      ...baseSchedule(),
      timesOfDay: [],
    }).expect(400);

    await setSchedule(auth.tokens.accessToken, created.id, {
      ...baseSchedule(),
      timesOfDay: ["8:00"],
    }).expect(400);

    await setSchedule(auth.tokens.accessToken, created.id, {
      ...baseSchedule(),
      timesOfDay: ["08:00", "08:00"],
    }).expect(400);

    await setSchedule(auth.tokens.accessToken, created.id, {
      ...baseSchedule(),
      startDate: "2026-12-13",
      endDate: "2026-12-12",
    }).expect(400);

    await setSchedule(auth.tokens.accessToken, created.id, {
      ...baseSchedule(),
      doseText: "   ",
    }).expect(400);
  });

  it("does not schedule another user's medicine", async () => {
    const a = await registerUser(ctx.app, { email: "sched-a@example.com" });
    const b = await registerUser(ctx.app, { email: "sched-b@example.com" });
    const bMedicine = await createMedicine(b.tokens.accessToken, { name: "B medicine" });

    await setSchedule(a.tokens.accessToken, bMedicine.id, baseSchedule()).expect(404);
    expect(await ctx.prisma.schedule.count({ where: { medicineId: bMedicine.id } })).toBe(0);
  });
});

describe("medicine isolation", () => {
  it("never lists, reads, updates or deletes another user's medicine", async () => {
    const a = await registerUser(ctx.app, { email: "med-a@example.com" });
    const b = await registerUser(ctx.app, { email: "med-b@example.com" });
    const bMedicine = await createMedicine(b.tokens.accessToken, { name: "B only" });

    const list = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/medicines`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(200);
    expect(list.body.total).toBe(0);

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/medicines/${bMedicine.id}`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(404);

    await request(ctx.app.getHttpServer())
      .patch(`${API_PREFIX}/medicines/${bMedicine.id}`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .send({ name: "Hijacked" })
      .expect(404);

    await request(ctx.app.getHttpServer())
      .delete(`${API_PREFIX}/medicines/${bMedicine.id}`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(404);

    const untouched = await ctx.prisma.medicine.findUniqueOrThrow({ where: { id: bMedicine.id } });
    expect(untouched.name).toBe("B only");
    expect(untouched.deletedAt).toBeNull();
  });
});
