import type { Dose, DoseStatus } from "@med/shared";
import { describe, expect, it } from "vitest";
import {
  buildNotificationPlan,
  DOSE_NOTIFICATION_PREFIX,
  MAX_SCHEDULED_NOTIFICATIONS,
} from "./notification-plan";

function dose(
  id: string,
  scheduledAt: string,
  overrides: Partial<Pick<Dose, "status" | "medicineName" | "doseText">> = {},
): Dose {
  const status: DoseStatus = overrides.status ?? "PENDING";
  return {
    id,
    medicineId: `med-${id}`,
    medicineName: overrides.medicineName ?? "Amoxicillin",
    scheduleId: "schedule-1",
    scheduledAt,
    status,
    takenAt: status === "TAKEN" ? "2026-12-13T17:00:00.000Z" : null,
    doseText: overrides.doseText ?? "1 capsule",
  };
}

const NOW = new Date("2026-12-13T18:00:00.000Z");
const CAIRO = "Africa/Cairo";

describe("buildNotificationPlan", () => {
  it("keeps only future pending doses, in time order", () => {
    const plan = buildNotificationPlan(
      [
        dose("late", "2026-12-14T09:00:00.000Z"),
        dose("past", "2026-12-13T17:00:00.000Z"),
        dose("taken", "2026-12-14T08:00:00.000Z", { status: "TAKEN" }),
        dose("missed", "2026-12-14T08:30:00.000Z", { status: "MISSED" }),
        dose("next", "2026-12-13T19:00:00.000Z"),
      ],
      { now: NOW, timeZone: CAIRO },
    );

    expect(plan.items.map((item) => item.doseIds)).toEqual([["next"], ["late"]]);
    expect(plan.dueCount).toBe(2);
    expect(plan.truncated).toBe(false);
  });

  it("merges doses that fall in the same minute", () => {
    const plan = buildNotificationPlan(
      [
        dose("a", "2026-12-14T08:00:20.000Z", {
          medicineName: "Amoxicillin",
          doseText: "1 capsule",
        }),
        dose("b", "2026-12-14T08:00:55.000Z", {
          medicineName: "Paracetamol",
          doseText: "2 tablets",
        }),
        dose("c", "2026-12-14T09:00:00.000Z"),
      ],
      { now: NOW, timeZone: CAIRO },
    );

    expect(plan.items).toHaveLength(2);
    expect(plan.items[0]?.doseIds).toEqual(["a", "b"]);
    expect(plan.items[0]?.identifier).toBe(
      `${DOSE_NOTIFICATION_PREFIX}${Math.floor(new Date("2026-12-14T08:00:20.000Z").getTime() / 60_000)}`,
    );
    expect(plan.items[0]?.body).toBe("2 doses due at 10:00");
  });

  it("hides the medicine name unless the user opted in", () => {
    const privatePlan = buildNotificationPlan(
      [dose("a", "2026-12-14T08:00:00.000Z", { medicineName: "Amoxicillin" })],
      { now: NOW, timeZone: CAIRO },
    );
    expect(privatePlan.items[0]?.title).toBe("Dose reminder");
    expect(privatePlan.items[0]?.body).toBe("1 capsule at 10:00");

    const openPlan = buildNotificationPlan(
      [dose("a", "2026-12-14T08:00:00.000Z", { medicineName: "Amoxicillin" })],
      { now: NOW, timeZone: CAIRO, showMedicineName: true },
    );
    expect(openPlan.items[0]?.body).toBe("Amoxicillin - 1 capsule at 10:00");
  });

  it("limits names when several medicines share a minute", () => {
    const plan = buildNotificationPlan(
      [
        dose("a", "2026-12-14T08:00:00.000Z", { medicineName: "Amoxicillin" }),
        dose("b", "2026-12-14T08:00:00.000Z", { medicineName: "Paracetamol" }),
        dose("c", "2026-12-14T08:00:00.000Z", { medicineName: "Ibuprofen" }),
        dose("d", "2026-12-14T08:00:00.000Z", { medicineName: "Vitamin D" }),
      ],
      { now: NOW, timeZone: CAIRO, showMedicineName: true },
    );
    expect(plan.items[0]?.body).toBe("Amoxicillin, Paracetamol and 2 more - 4 doses due at 10:00");
  });

  it("caps the queue and reports that more doses are waiting", () => {
    const doses = Array.from({ length: 65 }, (_, index) =>
      dose(`dose-${index}`, new Date(NOW.getTime() + (index + 1) * 60_000).toISOString()),
    );
    const plan = buildNotificationPlan(doses, { now: NOW, timeZone: CAIRO });

    expect(plan.items).toHaveLength(MAX_SCHEDULED_NOTIFICATIONS);
    expect(plan.dueCount).toBe(65);
    expect(plan.truncated).toBe(true);
  });

  it("skips doses already saved as taken offline", () => {
    const plan = buildNotificationPlan(
      [
        dose("queued", "2026-12-14T08:00:00.000Z"),
        dose("queued-alone", "2026-12-14T09:00:00.000Z"),
        dose("still-due", "2026-12-14T10:00:00.000Z"),
      ],
      { now: NOW, timeZone: CAIRO, ignoredDoseIds: ["queued", "queued-alone"] },
    );

    expect(plan.items.map((item) => item.doseIds)).toEqual([["still-due"]]);
    expect(plan.dueCount).toBe(1);
  });

  it("uses the account zone for the clock label, not the device zone", () => {
    const plan = buildNotificationPlan([dose("a", "2026-12-14T08:00:00.000Z")], {
      now: NOW,
      timeZone: CAIRO,
    });
    expect(plan.items[0]?.body).toContain("10:00");
  });
});
