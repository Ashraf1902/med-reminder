import type { Dose, DoseStatus } from "@med/shared";
import { describe, expect, it } from "vitest";
import {
  groupDosesByDay,
  historyDayLabel,
  historyDoseLine,
  historyRange,
  HISTORY_STATUS_OPTIONS,
} from "./history";

function dose(
  id: string,
  scheduledAt: string,
  overrides: Partial<Pick<Dose, "status" | "doseText">> = {},
): Dose {
  const status: DoseStatus = overrides.status ?? "PENDING";
  return {
    id,
    medicineId: "medicine-1",
    medicineName: "Amoxicillin",
    scheduleId: "schedule-1",
    scheduledAt,
    status,
    takenAt: status === "TAKEN" ? "2026-12-13T18:05:00.000Z" : null,
    doseText: overrides.doseText ?? "1 capsule",
  };
}

const NOW = new Date("2026-12-13T18:00:00.000Z");
const CAIRO = "Africa/Cairo";

describe("historyRange", () => {
  it("covers the last seven account-local days including today", () => {
    const range = historyRange(7, CAIRO, NOW);
    expect(range.startIso).toBe("2026-12-07");
    expect(range.from.toISOString()).toBe("2026-12-06T22:00:00.000Z");
    expect(range.to.toISOString()).toBe("2026-12-13T22:00:00.000Z");
  });

  it("covers thirty days ending with today", () => {
    const range = historyRange(30, CAIRO, NOW);
    expect(range.startIso).toBe("2026-11-14");
  });
});

describe("groupDosesByDay", () => {
  it("groups by account-local day, newest day first and clock order inside", () => {
    const groups = groupDosesByDay(
      [
        dose("late", "2026-12-13T20:00:00.000Z"),
        dose("early", "2026-12-13T07:00:00.000Z"),
        dose("previous", "2026-12-12T19:00:00.000Z"),
      ],
      CAIRO,
      NOW,
    );

    expect(groups.map((group) => group.day)).toEqual(["2026-12-13", "2026-12-12"]);
    expect(groups[0]?.doses.map((item) => item.id)).toEqual(["early", "late"]);
    expect(groups[0]?.label).toBe("Today");
    expect(groups[1]?.label).toBe("Yesterday");
  });

  it("uses the account zone at the day boundary", () => {
    // 23:00 UTC is already the next day in Cairo (UTC+2).
    const groups = groupDosesByDay(
      [dose("after-midnight", "2026-12-13T23:00:00.000Z")],
      CAIRO,
      NOW,
    );
    expect(groups[0]?.day).toBe("2026-12-14");
  });

  it("labels older days with a readable date", () => {
    expect(historyDayLabel("2026-12-01", CAIRO, NOW)).toBe("Tue, 1 Dec 2026");
  });

  it("formats a row with the account clock time and dose text", () => {
    expect(
      historyDoseLine(dose("a", "2026-12-13T18:45:00.000Z", { doseText: "1 capsule" }), CAIRO),
    ).toBe("20:45 · 1 capsule");
  });

  it("offers the three API statuses plus all", () => {
    expect(HISTORY_STATUS_OPTIONS.map((option) => option.value)).toEqual([
      "ALL",
      "TAKEN",
      "MISSED",
      "PENDING",
    ]);
  });
});
