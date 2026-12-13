import { describe, expect, it } from "vitest";
import {
  dateColumnToIso,
  eachPlainDate,
  isoToDateColumn,
  localDateString,
  localTimeToInstant,
  parsePlainDate,
} from "./time.js";

describe("localTimeToInstant", () => {
  it("converts a winter local time in Cairo to UTC (UTC+2)", () => {
    const instant = localTimeToInstant(parsePlainDate("2026-01-15"), "08:00", "Africa/Cairo");
    expect(instant.toISOString()).toBe("2026-01-15T06:00:00.000Z");
  });

  it("converts a summer local time in Cairo to UTC (UTC+3)", () => {
    const instant = localTimeToInstant(parsePlainDate("2026-07-15"), "08:00", "Africa/Cairo");
    expect(instant.toISOString()).toBe("2026-07-15T05:00:00.000Z");
  });

  it("moves a nonexistent DST-gap time forward instead of inventing one", () => {
    // Egypt starts DST at 00:00 on 2026-04-24, so local 00:30 does not exist.
    const instant = localTimeToInstant(parsePlainDate("2026-04-24"), "00:30", "Africa/Cairo");
    expect(instant.toISOString()).toBe("2026-04-23T22:30:00.000Z");
    expect(localDateString(instant, "Africa/Cairo")).toBe("2026-04-24");
  });

  it("uses the earlier instant for an ambiguous time", () => {
    // Egypt ends DST at 24:00 on 2026-10-29; 23:30 happens twice.
    const instant = localTimeToInstant(parsePlainDate("2026-10-29"), "23:30", "Africa/Cairo");
    expect(instant.toISOString()).toBe("2026-10-29T20:30:00.000Z");
  });

  it("keeps the local wall-clock time across a DST change", () => {
    const before = localTimeToInstant(parsePlainDate("2026-04-23"), "08:00", "Africa/Cairo");
    const after = localTimeToInstant(parsePlainDate("2026-04-25"), "08:00", "Africa/Cairo");
    expect(before.toISOString()).toBe("2026-04-23T06:00:00.000Z");
    expect(after.toISOString()).toBe("2026-04-25T05:00:00.000Z");
  });
});

describe("eachPlainDate", () => {
  it("is inclusive and crosses a month boundary", () => {
    const dates = eachPlainDate(parsePlainDate("2026-01-30"), parsePlainDate("2026-02-02"));
    expect(dates.map(String)).toEqual(["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-02"]);
  });

  it("returns nothing when the range is reversed", () => {
    expect(eachPlainDate(parsePlainDate("2026-02-02"), parsePlainDate("2026-02-01"))).toEqual([]);
  });
});

describe("date column helpers", () => {
  it("round-trips a calendar date through the database representation", () => {
    const column = isoToDateColumn("2026-12-13");
    expect(column.toISOString()).toBe("2026-12-13T00:00:00.000Z");
    expect(dateColumnToIso(column)).toBe("2026-12-13");
  });
});
