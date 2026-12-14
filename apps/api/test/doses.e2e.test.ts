import { API_PREFIX, type Dose, type Medicine, type PaginatedDoses } from "@med/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DoseGenerationService } from "../src/doses/dose-generation.service.js";
import { MissedDoseService } from "../src/doses/missed-dose.service.js";
import {
  bearer,
  createTestApp,
  registerUser,
  resetDatabase,
  type TestContext,
} from "./helpers/db.js";
import { addDays, todayInZone } from "./helpers/dates.js";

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

/** Creates a medicine with a schedule through the API and returns both ids. */
async function scheduleMedicine(
  token: string,
  timeZone: string,
  name = "Ibuprofen",
): Promise<{ medicine: Medicine; scheduleId: string }> {
  const response = await request(ctx.app.getHttpServer())
    .post(`${API_PREFIX}/medicines`)
    .set("Authorization", bearer(token))
    .send({ name, strength: "200 mg" })
    .expect(201);
  const medicine = response.body as Medicine;

  await request(ctx.app.getHttpServer())
    .put(`${API_PREFIX}/medicines/${medicine.id}/schedule`)
    .set("Authorization", bearer(token))
    .send({
      timesOfDay: ["09:00"],
      daysOfWeek: [],
      startDate: addDays(todayInZone(timeZone), 1),
      doseText: "1 tablet",
    })
    .expect(200);

  const schedule = await ctx.prisma.schedule.findFirstOrThrow({
    where: { medicineId: medicine.id },
  });
  return { medicine, scheduleId: schedule.id };
}

async function listDoses(token: string, query = ""): Promise<PaginatedDoses> {
  const response = await request(ctx.app.getHttpServer())
    .get(`${API_PREFIX}/doses${query}`)
    .set("Authorization", bearer(token))
    .expect(200);
  return response.body as PaginatedDoses;
}

describe("dose authentication", () => {
  it("requires a token", async () => {
    await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/doses`).expect(401);
    await request(ctx.app.getHttpServer()).post(`${API_PREFIX}/doses/x/take`).send({}).expect(401);
    await request(ctx.app.getHttpServer()).post(`${API_PREFIX}/doses/x/undo`).send({}).expect(401);
    await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/stats/adherence`).expect(401);
  });
});

describe("GET /doses", () => {
  it("lists generated doses with their medicine and dose text", async () => {
    const auth = await registerUser(ctx.app);
    await scheduleMedicine(auth.tokens.accessToken, auth.user.timezone);

    const page = await listDoses(auth.tokens.accessToken);
    expect(page.total).toBe(13);
    expect(page.items).toHaveLength(13);
    expect(page.items[0]).toMatchObject({
      medicineName: "Ibuprofen",
      doseText: "1 tablet",
      status: "PENDING",
      takenAt: null,
    });
  });

  it("filters by status, date range and paginates", async () => {
    const auth = await registerUser(ctx.app);
    await scheduleMedicine(auth.tokens.accessToken, auth.user.timezone);

    const all = await listDoses(auth.tokens.accessToken);
    const middle = all.items[6];
    if (!middle) {
      throw new Error("expected generated doses");
    }

    const taken = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${middle.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(200);
    expect((taken.body as Dose).status).toBe("TAKEN");

    const onlyTaken = await listDoses(auth.tokens.accessToken, "?status=TAKEN");
    expect(onlyTaken.total).toBe(1);
    expect(onlyTaken.items[0]?.id).toBe(middle.id);

    const onlyPending = await listDoses(
      auth.tokens.accessToken,
      "?status=PENDING&limit=2&offset=1",
    );
    expect(onlyPending.total).toBe(12);
    expect(onlyPending.items).toHaveLength(2);
    expect(onlyPending.limit).toBe(2);
    expect(onlyPending.offset).toBe(1);

    const from = middle.scheduledAt;
    const to = addDays(from.slice(0, 10), 3);
    const ranged = await listDoses(
      auth.tokens.accessToken,
      `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(`${to}T23:59:59.999Z`)}`,
    );
    expect(ranged.items.every((dose) => dose.scheduledAt >= from)).toBe(true);

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/doses?from=2026-12-31&to=2026-12-01`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(400);

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/doses?limit=500`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(400);
  });

  it("filters by medicine and never leaks another user's medicine", async () => {
    const auth = await registerUser(ctx.app);
    const a = await scheduleMedicine(auth.tokens.accessToken, auth.user.timezone, "Medicine A");
    const b = await scheduleMedicine(auth.tokens.accessToken, auth.user.timezone, "Medicine B");

    const onlyA = await listDoses(
      auth.tokens.accessToken,
      `?medicineId=${encodeURIComponent(a.medicine.id)}`,
    );
    expect(onlyA.total).toBe(13);
    expect(onlyA.items.every((dose) => dose.medicineId === a.medicine.id)).toBe(true);

    const other = await registerUser(ctx.app, { email: "filter-other@example.com" });
    const foreign = await scheduleMedicine(other.tokens.accessToken, other.user.timezone);
    const none = await listDoses(
      auth.tokens.accessToken,
      `?medicineId=${encodeURIComponent(foreign.medicine.id)}`,
    );
    expect(none.total).toBe(0);

    expect(b.medicine.id).not.toBe(a.medicine.id);
  });

  it("never shows another user's doses", async () => {
    const a = await registerUser(ctx.app, { email: "dose-a@example.com" });
    const b = await registerUser(ctx.app, { email: "dose-b@example.com" });
    await scheduleMedicine(b.tokens.accessToken, b.user.timezone, "B medicine");

    const pageA = await listDoses(a.tokens.accessToken);
    expect(pageA.total).toBe(0);
    expect(pageA.items).toEqual([]);

    const pageB = await listDoses(b.tokens.accessToken);
    expect(pageB.total).toBe(13);
  });
});

describe("POST /doses/:id/take", () => {
  it("marks a dose taken and is idempotent", async () => {
    const auth = await registerUser(ctx.app);
    await scheduleMedicine(auth.tokens.accessToken, auth.user.timezone);
    const [dose] = (await listDoses(auth.tokens.accessToken)).items;
    if (!dose) {
      throw new Error("expected a dose");
    }

    const first = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${dose.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(200);
    expect((first.body as Dose).status).toBe("TAKEN");
    expect((first.body as Dose).takenAt).not.toBeNull();

    const again = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${dose.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ takenAt: "2020-01-01T00:00:00.000Z" })
      .expect(200);
    expect((again.body as Dose).takenAt).toBe((first.body as Dose).takenAt);
  });

  it("accepts an explicit past takenAt and rejects a future one", async () => {
    const auth = await registerUser(ctx.app);
    await scheduleMedicine(auth.tokens.accessToken, auth.user.timezone);
    const [first, second] = (await listDoses(auth.tokens.accessToken)).items;
    if (!first || !second) {
      throw new Error("expected two doses");
    }

    const explicit = "2026-01-02T03:04:05.000Z";
    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${first.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ takenAt: explicit })
      .expect(200);
    expect((response.body as Dose).takenAt).toBe(explicit);

    const future = new Date(Date.now() + 30 * 60_000).toISOString();
    const rejected = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${second.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ takenAt: future })
      .expect(400);
    expect(rejected.body).toMatchObject({ code: "TAKEN_AT_IN_FUTURE" });

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${second.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ takenAt: "not-a-date" })
      .expect(400);
  });

  it("turns a MISSED dose TAKEN when an offline take syncs late", async () => {
    const auth = await registerUser(ctx.app);
    const { medicine, scheduleId } = await scheduleMedicine(
      auth.tokens.accessToken,
      auth.user.timezone,
    );
    const scheduledAt = new Date(Date.now() - 3 * 60 * 60_000);
    const missed = await ctx.prisma.doseEvent.create({
      data: {
        userId: auth.user.id,
        medicineId: medicine.id,
        scheduleId,
        scheduledAt,
        status: "MISSED",
      },
    });
    const takenAt = new Date(Date.now() - 2 * 60 * 60_000).toISOString();

    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${missed.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({ takenAt })
      .expect(200);

    expect(response.body).toMatchObject({
      id: missed.id,
      status: "TAKEN",
      takenAt,
    });
    const stored = await ctx.prisma.doseEvent.findUniqueOrThrow({ where: { id: missed.id } });
    expect(stored.status).toBe("TAKEN");
    expect(stored.takenAt?.toISOString()).toBe(takenAt);
  });

  it("cannot take another user's dose", async () => {
    const a = await registerUser(ctx.app, { email: "take-a@example.com" });
    const b = await registerUser(ctx.app, { email: "take-b@example.com" });
    await scheduleMedicine(b.tokens.accessToken, b.user.timezone, "B medicine");
    const [bDose] = (await listDoses(b.tokens.accessToken)).items;
    if (!bDose) {
      throw new Error("expected a dose");
    }

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${bDose.id}/take`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .send({})
      .expect(404);

    const untouched = await ctx.prisma.doseEvent.findUniqueOrThrow({ where: { id: bDose.id } });
    expect(untouched.status).toBe("PENDING");
  });
});

describe("POST /doses/:id/undo", () => {
  it("returns a future dose to PENDING", async () => {
    const auth = await registerUser(ctx.app);
    await scheduleMedicine(auth.tokens.accessToken, auth.user.timezone);
    const [dose] = (await listDoses(auth.tokens.accessToken)).items;
    if (!dose) {
      throw new Error("expected a dose");
    }

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${dose.id}/take`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(200);

    const undone = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${dose.id}/undo`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(200);
    expect(undone.body).toMatchObject({ status: "PENDING", takenAt: null });
  });

  it("marks an undone past dose MISSED and is idempotent", async () => {
    const auth = await registerUser(ctx.app);
    const { medicine, scheduleId } = await scheduleMedicine(
      auth.tokens.accessToken,
      auth.user.timezone,
    );
    const past = await ctx.prisma.doseEvent.create({
      data: {
        userId: auth.user.id,
        medicineId: medicine.id,
        scheduleId,
        scheduledAt: new Date(Date.now() - 3 * 60 * 60_000),
        status: "TAKEN",
        takenAt: new Date(Date.now() - 2 * 60 * 60_000),
      },
    });

    const undone = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${past.id}/undo`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(200);
    expect(undone.body).toMatchObject({ status: "MISSED", takenAt: null });

    const again = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${past.id}/undo`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .send({})
      .expect(200);
    expect(again.body).toMatchObject({ status: "MISSED" });
  });

  it("cannot undo another user's dose", async () => {
    const a = await registerUser(ctx.app, { email: "undo-a@example.com" });
    const b = await registerUser(ctx.app, { email: "undo-b@example.com" });
    await scheduleMedicine(b.tokens.accessToken, b.user.timezone, "B medicine");
    const [bDose] = (await listDoses(b.tokens.accessToken)).items;
    if (!bDose) {
      throw new Error("expected a dose");
    }

    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/doses/${bDose.id}/undo`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .send({})
      .expect(404);
  });
});

describe("missed-dose job", () => {
  it("marks only pending doses past the grace period", async () => {
    const auth = await registerUser(ctx.app);
    const { medicine, scheduleId } = await scheduleMedicine(
      auth.tokens.accessToken,
      auth.user.timezone,
    );

    const seed = (minutesAgo: number, status: "PENDING" | "TAKEN") =>
      ctx.prisma.doseEvent.create({
        data: {
          userId: auth.user.id,
          medicineId: medicine.id,
          scheduleId,
          scheduledAt: new Date(Date.now() - minutesAgo * 60_000),
          status,
          takenAt: status === "TAKEN" ? new Date() : null,
        },
      });

    const old = await seed(3 * 60, "PENDING");
    const recent = await seed(5, "PENDING");
    const taken = await seed(4 * 60, "TAKEN");

    const missed = ctx.app.get(MissedDoseService);
    expect(await missed.markMissed(new Date(), 120)).toBe(1);

    expect((await ctx.prisma.doseEvent.findUniqueOrThrow({ where: { id: old.id } })).status).toBe(
      "MISSED",
    );
    expect(
      (await ctx.prisma.doseEvent.findUniqueOrThrow({ where: { id: recent.id } })).status,
    ).toBe("PENDING");
    expect((await ctx.prisma.doseEvent.findUniqueOrThrow({ where: { id: taken.id } })).status).toBe(
      "TAKEN",
    );
  });

  it("does not touch doses inside the grace period", async () => {
    const auth = await registerUser(ctx.app);
    const { medicine, scheduleId } = await scheduleMedicine(
      auth.tokens.accessToken,
      auth.user.timezone,
    );
    const dose = await ctx.prisma.doseEvent.create({
      data: {
        userId: auth.user.id,
        medicineId: medicine.id,
        scheduleId,
        scheduledAt: new Date(Date.now() - 60_000),
      },
    });

    const missed = ctx.app.get(MissedDoseService);
    expect(await missed.markMissed(new Date(), 120)).toBe(0);
    expect((await ctx.prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } })).status).toBe(
      "PENDING",
    );
  });
});

describe("dose generation across DST", () => {
  it("keeps the local wall-clock time when the zone shifts", async () => {
    const auth = await registerUser(ctx.app, { timezone: "Africa/Cairo" });
    const medicine = await ctx.prisma.medicine.create({
      data: {
        userId: auth.user.id,
        name: "DST medicine",
        schedules: {
          create: {
            timesOfDay: ["00:30"],
            daysOfWeek: [],
            startDate: new Date("2026-04-01T00:00:00.000Z"),
            doseText: "1 tablet",
          },
        },
      },
      include: { schedules: true },
    });
    const schedule = medicine.schedules[0];
    if (!schedule) {
      throw new Error("expected a schedule");
    }

    const generation = ctx.app.get(DoseGenerationService);
    expect(
      await generation.generateForSchedule(schedule.id, new Date("2026-04-20T12:00:00.000Z"), 14),
    ).toBe(14);

    const dstDose = await ctx.prisma.doseEvent.findFirst({
      where: {
        scheduleId: schedule.id,
        scheduledAt: new Date("2026-04-23T22:30:00.000Z"),
      },
    });
    // Egypt starts DST at 00:00 on 2026-04-24, so local 00:30 is 22:30 UTC the day before.
    expect(dstDose?.scheduledAt.toISOString()).toBe("2026-04-23T22:30:00.000Z");
  });
});
