import { describe, expect, it } from "vitest";
import {
  adherenceQuerySchema,
  createMedicineSchema,
  doseListQuerySchema,
  isoDateSchema,
  scheduleInputSchema,
  takeDoseSchema,
  updateMedicineSchema,
} from "./medicine.js";

describe("isoDateSchema", () => {
  it("accepts a real date", () => {
    expect(isoDateSchema.parse("2026-12-13")).toBe("2026-12-13");
  });

  it("rejects an impossible date", () => {
    expect(isoDateSchema.safeParse("2026-02-30").success).toBe(false);
  });

  it("rejects another format", () => {
    expect(isoDateSchema.safeParse("13/12/2026").success).toBe(false);
  });
});

describe("createMedicineSchema", () => {
  it("trims fields and accepts optional nulls", () => {
    expect(
      createMedicineSchema.parse({
        name: "  Amoxicillin ",
        strength: " 500 mg ",
        form: null,
        notes: undefined,
      }),
    ).toEqual({ name: "Amoxicillin", strength: "500 mg", form: null });
  });

  it("rejects an empty name", () => {
    expect(createMedicineSchema.safeParse({ name: "   " }).success).toBe(false);
  });
});

describe("updateMedicineSchema", () => {
  it("rejects an empty update", () => {
    expect(updateMedicineSchema.safeParse({}).success).toBe(false);
  });

  it("accepts a single field", () => {
    expect(updateMedicineSchema.parse({ active: false })).toEqual({ active: false });
  });
});

describe("scheduleInputSchema", () => {
  const base = {
    timesOfDay: ["08:00", "20:00"],
    daysOfWeek: [1, 3, 5],
    startDate: "2026-12-13",
    doseText: "1 tablet",
  };

  it("accepts a complete schedule", () => {
    expect(scheduleInputSchema.parse(base)).toMatchObject(base);
  });

  it("rejects duplicate times", () => {
    expect(scheduleInputSchema.safeParse({ ...base, timesOfDay: ["08:00", "08:00"] }).success).toBe(
      false,
    );
  });

  it("rejects an end date before the start", () => {
    expect(scheduleInputSchema.safeParse({ ...base, endDate: "2026-12-12" }).success).toBe(false);
  });

  it("rejects a 24-hour value that does not exist", () => {
    expect(scheduleInputSchema.safeParse({ ...base, timesOfDay: ["24:00"] }).success).toBe(false);
  });

  it("defaults daysOfWeek to every day", () => {
    const parsed = scheduleInputSchema.parse({ ...base, daysOfWeek: undefined });
    expect(parsed.daysOfWeek).toEqual([]);
  });
});

describe("doseListQuerySchema", () => {
  it("coerces limits from query strings", () => {
    expect(doseListQuerySchema.parse({ limit: "25", offset: "5" })).toMatchObject({
      limit: 25,
      offset: 5,
    });
  });

  it("rejects a reversed range", () => {
    expect(doseListQuerySchema.safeParse({ from: "2026-12-13", to: "2026-12-01" }).success).toBe(
      false,
    );
  });

  it("rejects a limit over the cap", () => {
    expect(doseListQuerySchema.safeParse({ limit: "500" }).success).toBe(false);
  });

  it("accepts a medicine filter and rejects an empty id", () => {
    expect(doseListQuerySchema.parse({ medicineId: "med-1" }).medicineId).toBe("med-1");
    expect(doseListQuerySchema.safeParse({ medicineId: "" }).success).toBe(false);
  });
});

describe("takeDoseSchema", () => {
  it("coerces a timestamp", () => {
    const value = takeDoseSchema.parse({ takenAt: "2026-12-13T08:05:00.000Z" });
    expect(value.takenAt?.toISOString()).toBe("2026-12-13T08:05:00.000Z");
  });

  it("accepts an empty body", () => {
    expect(takeDoseSchema.parse({})).toEqual({});
  });
});

describe("adherenceQuerySchema", () => {
  it("requires both bounds", () => {
    expect(adherenceQuerySchema.safeParse({ from: "2026-12-01" }).success).toBe(false);
  });

  it("accepts a valid range", () => {
    expect(adherenceQuerySchema.parse({ from: "2026-12-01", to: "2026-12-13" })).toBeTruthy();
  });
});
