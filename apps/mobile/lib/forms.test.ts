import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  buildScheduleInput,
  dayRangeForIso,
  doseStatusLabel,
  formatClock,
  formatIsoDate,
  formatScheduleSummary,
  groupDosesByTime,
  isValidIsoDate,
  normaliseTimeOfDay,
  startOfLocalDay,
  todayIso,
  todayIsoInZone,
  toggleDay,
  weekdayOf,
} from "./forms";

describe("dates", () => {
  it("normalises typed times", () => {
    expect(normaliseTimeOfDay("8:5")).toBe("08:05");
    expect(normaliseTimeOfDay(" 23:59 ")).toBe("23:59");
    expect(normaliseTimeOfDay("24:00")).toBeNull();
    expect(normaliseTimeOfDay("8.30")).toBeNull();
    expect(normaliseTimeOfDay("")).toBeNull();
  });

  it("accepts only real calendar dates", () => {
    expect(isValidIsoDate("2026-12-13")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("13/12/2026")).toBe(false);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysIso("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("maps ISO weekdays from Monday", () => {
    expect(weekdayOf("2026-12-14")).toBe(1);
    expect(weekdayOf("2026-12-13")).toBe(7);
  });

  it("uses the local calendar day for today", () => {
    expect(todayIso(new Date(2026, 11, 13, 23, 30))).toBe("2026-12-13");
    const start = startOfLocalDay(new Date(2026, 11, 13, 23, 30));
    expect(start.getDate()).toBe(13);
    expect(start.getHours()).toBe(0);
  });

  it("formats dates and clock times", () => {
    expect(formatIsoDate("2026-12-13")).toContain("2026");
    expect(formatIsoDate("not-a-date")).toBe("not-a-date");
    expect(formatClock("2026-12-13T06:05:00.000Z", "en-GB")).toMatch(/^\d{2}:\d{2}$/);
  });

  it("uses the account time zone for the calendar day", () => {
    expect(todayIsoInZone("Africa/Cairo", new Date("2026-12-13T22:30:00.000Z"))).toBe("2026-12-14");
    expect(todayIsoInZone("America/New_York", new Date("2026-12-14T02:30:00.000Z"))).toBe(
      "2026-12-13",
    );
    expect(formatClock("2026-12-13T06:05:00.000Z", "en-GB", "Africa/Cairo")).toBe("08:05");
  });

  it("builds a 24-hour day range and a 25-hour fall-back day", () => {
    const summer = dayRangeForIso("2026-07-10", "Africa/Cairo");
    expect(summer.from.toISOString()).toBe("2026-07-09T21:00:00.000Z");
    expect(summer.to.toISOString()).toBe("2026-07-10T21:00:00.000Z");

    const fallBack = dayRangeForIso("2026-11-01", "America/New_York");
    expect(fallBack.from.toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(fallBack.to.toISOString()).toBe("2026-11-02T05:00:00.000Z");
  });

  it("summarises schedules", () => {
    expect(formatScheduleSummary(["08:00", "20:00"], [])).toBe("08:00, 20:00 every day");
    expect(formatScheduleSummary(["08:00"], [1, 5])).toBe("08:00 on Mon, Fri");
  });
});

describe("schedule draft", () => {
  const base = {
    times: ["08:00", "20:00"],
    days: [],
    startDate: "2026-12-13",
    endDate: "",
    doseText: "1 tablet",
  };

  it("builds the API input and normalises typed times", () => {
    const result = buildScheduleInput({ ...base, times: ["8:0", "20:30"] });
    expect(result).toEqual({
      ok: true,
      value: {
        timesOfDay: ["08:00", "20:30"],
        daysOfWeek: [],
        startDate: "2026-12-13",
        endDate: null,
        doseText: "1 tablet",
      },
    });
  });

  it("rejects invalid, duplicate and empty times", () => {
    expect(buildScheduleInput({ ...base, times: ["25:00"] }).ok).toBe(false);
    expect(buildScheduleInput({ ...base, times: ["08:00", "8:00"] }).ok).toBe(false);
    expect(buildScheduleInput({ ...base, times: [] }).ok).toBe(false);
    const tooMany = buildScheduleInput({
      ...base,
      times: ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00"],
    });
    expect(tooMany.ok).toBe(false);
  });

  it("rejects an end date before the start date", () => {
    const result = buildScheduleInput({ ...base, endDate: "2026-12-12" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.endDate).toContain("end date");
    }
  });

  it("requires a dose description", () => {
    const result = buildScheduleInput({ ...base, doseText: "  " });
    expect(result.ok).toBe(false);
  });

  it("toggles weekdays in ISO order", () => {
    expect(toggleDay([], 3)).toEqual([3]);
    expect(toggleDay([3], 1)).toEqual([1, 3]);
    expect(toggleDay([1, 3], 3)).toEqual([1]);
  });
});

describe("dose display", () => {
  it("labels status in text, not colour alone", () => {
    expect(doseStatusLabel("TAKEN").label).toBe("Taken");
    expect(doseStatusLabel("MISSED").label).toBe("Missed");
    expect(
      doseStatusLabel("PENDING", new Date("2026-12-13T10:00:00Z"), "2026-12-13T09:00:00Z").label,
    ).toBe("Due");
    expect(
      doseStatusLabel("PENDING", new Date("2026-12-13T10:00:00Z"), "2026-12-13T11:00:00Z").label,
    ).toBe("Upcoming");
  });

  it("groups doses by local clock time", () => {
    const a = { scheduledAt: "2026-12-13T06:00:00.000Z" };
    const b = { scheduledAt: "2026-12-13T06:00:00.000Z" };
    const c = { scheduledAt: "2026-12-13T18:00:00.000Z" };
    const groups = groupDosesByTime([c, a, b]);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.doses).toHaveLength(2);
    expect(groups.map((group) => group.time)).toEqual(
      [...groups.map((group) => group.time)].sort(),
    );
  });
});
