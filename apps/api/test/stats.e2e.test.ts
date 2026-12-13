import { API_PREFIX, type AdherenceStats, type Medicine } from "@med/shared";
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

async function seedDoses(
  userId: string,
  medicineId: string,
  scheduleId: string,
  specs: { hoursAgo: number; status: "PENDING" | "TAKEN" | "MISSED" }[],
): Promise<void> {
  await ctx.prisma.doseEvent.createMany({
    data: specs.map((spec) => ({
      userId,
      medicineId,
      scheduleId,
      scheduledAt: new Date(Date.now() - spec.hoursAgo * 60 * 60_000),
      status: spec.status,
      takenAt: spec.status === "TAKEN" ? new Date() : null,
    })),
  });
}

async function createMedicineWithSchedule(
  token: string,
  _timezone: string,
  name = "Stats medicine",
): Promise<{ medicine: Medicine; scheduleId: string }> {
  const created = await request(ctx.app.getHttpServer())
    .post(`${API_PREFIX}/medicines`)
    .set("Authorization", bearer(token))
    .send({ name })
    .expect(201);
  const medicine = created.body as Medicine;

  await request(ctx.app.getHttpServer())
    .put(`${API_PREFIX}/medicines/${medicine.id}/schedule`)
    .set("Authorization", bearer(token))
    .send({
      timesOfDay: ["08:00"],
      daysOfWeek: [],
      startDate: "2020-01-01",
      doseText: "1 tablet",
    })
    .expect(200);

  const schedule = await ctx.prisma.schedule.findFirstOrThrow({
    where: { medicineId: medicine.id },
  });
  // Setting a schedule generates doses for the next 14 days. The stats tests
  // seed their own rows; without this, today's generated dose lands in the
  // range whenever the suite runs after that clock time.
  await ctx.prisma.doseEvent.deleteMany({ where: { medicineId: medicine.id } });
  return { medicine, scheduleId: schedule.id };
}

function range(hoursAgo: number, hoursAhead = 0): { from: string; to: string } {
  return {
    from: new Date(Date.now() - hoursAgo * 60 * 60_000).toISOString(),
    to: new Date(Date.now() + hoursAhead * 60 * 60_000).toISOString(),
  };
}

describe("GET /stats/adherence", () => {
  it("counts taken, missed and pending doses in the range", async () => {
    const auth = await registerUser(ctx.app);
    const { medicine, scheduleId } = await createMedicineWithSchedule(
      auth.tokens.accessToken,
      auth.user.timezone,
    );

    await seedDoses(auth.user.id, medicine.id, scheduleId, [
      { hoursAgo: 10, status: "TAKEN" },
      { hoursAgo: 8, status: "TAKEN" },
      { hoursAgo: 6, status: "MISSED" },
      { hoursAgo: 2, status: "PENDING" },
      { hoursAgo: 50, status: "TAKEN" }, // outside the 24-hour window
    ]);

    const { from, to } = range(24);
    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/stats/adherence`)
      .query({ from, to })
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);

    const stats = response.body as AdherenceStats;
    expect(stats).toMatchObject({ taken: 2, missed: 1, pending: 1, adherencePercent: 67 });
  });

  it("reports 0% when nothing has been judged yet", async () => {
    const auth = await registerUser(ctx.app);
    const { medicine, scheduleId } = await createMedicineWithSchedule(
      auth.tokens.accessToken,
      auth.user.timezone,
    );
    await seedDoses(auth.user.id, medicine.id, scheduleId, [{ hoursAgo: 1, status: "PENDING" }]);

    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/stats/adherence`)
      .query(range(24))
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);

    expect(response.body).toMatchObject({ taken: 0, missed: 0, pending: 1, adherencePercent: 0 });
  });

  it("validates the range", async () => {
    const auth = await registerUser(ctx.app);

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/stats/adherence`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(400);

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/stats/adherence`)
      .query({ from: "2026-12-13T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" })
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(400);
  });

  it("never counts another user's doses", async () => {
    const a = await registerUser(ctx.app, { email: "stats-a@example.com" });
    const b = await registerUser(ctx.app, { email: "stats-b@example.com" });
    const bData = await createMedicineWithSchedule(
      b.tokens.accessToken,
      b.user.timezone,
      "B medicine",
    );
    await seedDoses(b.user.id, bData.medicine.id, bData.scheduleId, [
      { hoursAgo: 5, status: "TAKEN" },
      { hoursAgo: 4, status: "MISSED" },
    ]);

    const response = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/stats/adherence`)
      .query(range(24))
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(200);

    expect(response.body).toMatchObject({ taken: 0, missed: 0, pending: 0, adherencePercent: 0 });
  });
});
