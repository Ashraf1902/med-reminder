import type { Dose, Medicine, Schedule } from "@med/shared";
import { dateColumnToIso } from "../common/time.js";

export interface ScheduleRow {
  id: string;
  medicineId: string;
  timesOfDay: string[];
  daysOfWeek: number[];
  startDate: Date;
  endDate: Date | null;
  doseText: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MedicineRow {
  id: string;
  name: string;
  strength: string | null;
  form: string | null;
  notes: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toSchedule(row: ScheduleRow): Schedule {
  return {
    id: row.id,
    medicineId: row.medicineId,
    timesOfDay: row.timesOfDay,
    daysOfWeek: row.daysOfWeek,
    startDate: dateColumnToIso(row.startDate),
    endDate: row.endDate ? dateColumnToIso(row.endDate) : null,
    doseText: row.doseText,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toMedicine(row: MedicineRow, schedules: ScheduleRow[]): Medicine {
  const schedule = schedules[0];
  return {
    id: row.id,
    name: row.name,
    strength: row.strength,
    form: row.form,
    notes: row.notes,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    schedule: schedule ? toSchedule(schedule) : null,
  };
}

export interface DoseRow {
  id: string;
  medicineId: string;
  scheduleId: string;
  scheduledAt: Date;
  status: "PENDING" | "TAKEN" | "MISSED";
  takenAt: Date | null;
  medicine: { name: string };
  schedule: { doseText: string };
}

export function toDose(row: DoseRow): Dose {
  return {
    id: row.id,
    medicineId: row.medicineId,
    medicineName: row.medicine.name,
    scheduleId: row.scheduleId,
    scheduledAt: row.scheduledAt.toISOString(),
    status: row.status,
    takenAt: row.takenAt ? row.takenAt.toISOString() : null,
    doseText: row.schedule.doseText,
  };
}
