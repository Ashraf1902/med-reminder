import { z } from "zod";

const trimmed = (max: number) => z.string().trim().max(max);

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "That date does not exist");

export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm in 24-hour local time");

export const doseStatusSchema = z.enum(["PENDING", "TAKEN", "MISSED"]);
export type DoseStatus = z.infer<typeof doseStatusSchema>;

const medicineFields = {
  name: z.string().trim().min(1, "Name is required").max(120, "Use at most 120 characters"),
  strength: trimmed(60).nullable().optional(),
  form: trimmed(60).nullable().optional(),
  notes: trimmed(1000).nullable().optional(),
};

export const createMedicineSchema = z.object(medicineFields);
export type CreateMedicineInput = z.infer<typeof createMedicineSchema>;

export const updateMedicineSchema = z
  .object({ ...medicineFields, active: z.boolean().optional() })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field");
export type UpdateMedicineInput = z.infer<typeof updateMedicineSchema>;

export const scheduleInputSchema = z
  .object({
    timesOfDay: z
      .array(timeOfDaySchema)
      .min(1, "Add at least one time")
      .max(6, "Use at most 6 times a day")
      .refine((times) => new Set(times).size === times.length, "Times must be unique"),
    /** ISO weekdays, 1 = Monday ... 7 = Sunday. Empty means every day. */
    daysOfWeek: z
      .array(z.number().int().min(1).max(7))
      .max(7)
      .default([])
      .refine((days) => new Set(days).size === days.length, "Days must be unique"),
    startDate: isoDateSchema,
    endDate: isoDateSchema.nullable().optional(),
    doseText: z.string().trim().min(1, "Dose is required").max(120, "Use at most 120 characters"),
  })
  .refine((value) => !value.endDate || value.endDate >= value.startDate, {
    message: "The end date cannot be before the start date",
    path: ["endDate"],
  });
export type ScheduleInput = z.infer<typeof scheduleInputSchema>;

export const scheduleSchema = z.object({
  id: z.string().min(1),
  medicineId: z.string().min(1),
  timesOfDay: z.array(timeOfDaySchema),
  daysOfWeek: z.array(z.number().int().min(1).max(7)),
  startDate: isoDateSchema,
  endDate: isoDateSchema.nullable(),
  doseText: z.string().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Schedule = z.infer<typeof scheduleSchema>;

export const medicineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  strength: z.string().nullable(),
  form: z.string().nullable(),
  notes: z.string().nullable(),
  active: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  schedule: scheduleSchema.nullable(),
});
export type Medicine = z.infer<typeof medicineSchema>;

export const medicineListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type MedicineListQuery = z.infer<typeof medicineListQuerySchema>;

export const paginatedMedicinesSchema = z.object({
  items: z.array(medicineSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type PaginatedMedicines = z.infer<typeof paginatedMedicinesSchema>;

export const doseSchema = z.object({
  id: z.string().min(1),
  medicineId: z.string().min(1),
  medicineName: z.string().min(1),
  scheduleId: z.string().min(1),
  scheduledAt: z.iso.datetime(),
  status: doseStatusSchema,
  takenAt: z.iso.datetime().nullable(),
  doseText: z.string().min(1),
});
export type Dose = z.infer<typeof doseSchema>;

export const doseListQuerySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    status: doseStatusSchema.optional(),
    /** Web history filters by one medicine. */
    medicineId: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: "from must be before to",
    path: ["from"],
  });
export type DoseListQuery = z.infer<typeof doseListQuerySchema>;

export const paginatedDosesSchema = z.object({
  items: z.array(doseSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type PaginatedDoses = z.infer<typeof paginatedDosesSchema>;

export const takeDoseSchema = z.object({
  /** When the user actually took it. Offline queue sends the original local time. */
  takenAt: z.coerce.date().optional(),
});
export type TakeDoseInput = z.infer<typeof takeDoseSchema>;

export const adherenceQuerySchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
  })
  .refine((value) => value.from <= value.to, {
    message: "from must be before to",
    path: ["from"],
  });
export type AdherenceQuery = z.infer<typeof adherenceQuerySchema>;

export const adherenceStatsSchema = z.object({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  taken: z.number().int().nonnegative(),
  missed: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  /** Taken / (taken + missed), 0-100. Pending doses are excluded. */
  adherencePercent: z.number().min(0).max(100),
});
export type AdherenceStats = z.infer<typeof adherenceStatsSchema>;
