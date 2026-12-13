/**
 * Pure date and schedule helpers. No React Native imports, so they are unit
 * tested with Vitest. Date-only strings are handled in UTC to avoid the device
 * time zone changing the calendar day; clock times use the device zone because
 * a reminder is a local wall-clock idea.
 *
 * A dose belongs to the account's time zone, not the phone's current one, so
 * today's range and every displayed clock time are computed in that zone.
 */
import { Temporal } from "@js-temporal/polyfill";

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const WEEKDAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 7, short: "Sun", long: "Sunday" },
] as const;

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

/** Accepts "9:5" or "09:05" and returns "09:05", or null when not a valid time. */
export function normaliseTimeOfDay(input: string): string | null {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(input.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return `${pad(hours)}:${pad(minutes)}`;
}

export function isValidTimeOfDay(input: string): boolean {
  return CLOCK_TIME.test(input.trim());
}

export function isValidIsoDate(input: string): boolean {
  if (!ISO_DATE.test(input)) {
    return false;
  }
  const date = new Date(`${input}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === input;
}

export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Calendar date in `timeZone` for the given instant. */
export function todayIsoInZone(timeZone: string, now: Date = new Date()): string {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

/**
 * The absolute instants of local midnight to next local midnight in `timeZone`.
 * `Temporal` resolves daylight-saving gaps the same way the API's dose
 * generation does, so the phone asks for exactly the day the API generated.
 */
export function dayRangeForIso(isoDate: string, timeZone: string): { from: Date; to: Date } {
  const start = Temporal.PlainDate.from(isoDate).toZonedDateTime(timeZone);
  const end = start.add({ days: 1 });
  return {
    from: new Date(start.epochMilliseconds),
    to: new Date(end.epochMilliseconds),
  };
}

export function addDaysIso(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** ISO weekday for a date-only string, 1 = Monday ... 7 = Sunday. */
export function weekdayOf(isoDate: string): number {
  const day = new Date(`${isoDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function weekdayLabel(value: number): string {
  return WEEKDAYS.find((day) => day.value === value)?.short ?? "";
}

/** "2026-12-13" -> "Sat 13 Dec 2026". Falls back to the raw value. */
export function formatIsoDate(isoDate: string, locale = "en-GB"): string {
  if (!isValidIsoDate(isoDate)) {
    return isoDate;
  }
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00.000Z`));
}

/** Local clock time of an ISO instant, e.g. "08:30", optionally in a time zone. */
export function formatClock(instant: string, locale = "en-GB", timeZone?: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function formatDayHeading(
  date: Date = new Date(),
  locale = "en-GB",
  timeZone?: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

/** Local midnight for the day containing `now`. */
export function startOfLocalDay(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function endOfLocalDay(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

export function formatScheduleSummary(
  timesOfDay: readonly string[],
  daysOfWeek: readonly number[],
): string {
  const times = [...timesOfDay].sort().join(", ");
  if (daysOfWeek.length === 0) {
    return `${times} every day`;
  }
  const days = [...daysOfWeek]
    .sort((a, b) => a - b)
    .map((day) => weekdayLabel(day))
    .join(", ");
  return `${times} on ${days}`;
}

export interface MedicineFieldValues {
  name: string;
  strength: string;
  form: string;
  notes: string;
}

export interface ScheduleFieldValues {
  times: string[];
  days: number[];
  startDate: string;
  endDate: string;
  doseText: string;
}

export interface ScheduleDraftTime {
  value: string;
}

/**
 * Turns the raw schedule form into the API shape, with field-level errors the
 * form can render. The API validates again; this exists for fast feedback.
 */
export function buildScheduleInput(values: ScheduleFieldValues):
  | {
      ok: true;
      value: {
        timesOfDay: string[];
        daysOfWeek: number[];
        startDate: string;
        endDate: string | null;
        doseText: string;
      };
    }
  | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const times = values.times.map(normaliseTimeOfDay);
  if (times.some((time) => time === null)) {
    errors.times = "Use 24-hour times like 08:00";
  } else if (new Set(times).size !== times.length) {
    errors.times = "Times must be unique";
  } else if (times.length === 0) {
    errors.times = "Add at least one time";
  } else if (times.length > 6) {
    errors.times = "Use at most 6 times a day";
  }

  if (!isValidIsoDate(values.startDate)) {
    errors.startDate = "Use a date like 2026-12-13";
  }
  if (values.endDate && !isValidIsoDate(values.endDate)) {
    errors.endDate = "Use a date like 2026-12-13";
  } else if (values.endDate && values.endDate < values.startDate) {
    errors.endDate = "The end date cannot be before the start date";
  }
  if (!values.doseText.trim()) {
    errors.doseText = "Describe the dose, for example 1 tablet";
  } else if (values.doseText.trim().length > 120) {
    errors.doseText = "Use at most 120 characters";
  }
  if (new Set(values.days).size !== values.days.length) {
    errors.days = "Days must be unique";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      timesOfDay: times as string[],
      daysOfWeek: [...values.days].sort((a, b) => a - b),
      startDate: values.startDate,
      endDate: values.endDate || null,
      doseText: values.doseText.trim(),
    },
  };
}

export type DoseStatus = "PENDING" | "TAKEN" | "MISSED";

export interface StatusTone {
  label: string;
  tone: "neutral" | "success" | "danger";
}

export function doseStatusLabel(
  status: DoseStatus,
  now: Date = new Date(),
  scheduledAt?: string,
): StatusTone {
  if (status === "TAKEN") {
    return { label: "Taken", tone: "success" };
  }
  if (status === "MISSED") {
    return { label: "Missed", tone: "danger" };
  }
  if (scheduledAt) {
    const scheduled = new Date(scheduledAt).getTime();
    if (!Number.isNaN(scheduled) && scheduled < now.getTime()) {
      return { label: "Due", tone: "neutral" };
    }
  }
  return { label: "Upcoming", tone: "neutral" };
}

/** Groups doses by local clock time for the Today list. */
export function groupDosesByTime<T extends { scheduledAt: string }>(
  doses: readonly T[],
): { time: string; doses: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const dose of doses) {
    const time = formatClock(dose.scheduledAt);
    const bucket = groups.get(time);
    if (bucket) {
      bucket.push(dose);
    } else {
      groups.set(time, [dose]);
    }
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([time, items]) => ({ time, doses: items }));
}

/** Mirrors the API's ISO weekday contract when a schedule is edited. */
export function toggleDay(days: readonly number[], day: number): number[] {
  return days.includes(day)
    ? days.filter((value) => value !== day)
    : [...days, day].sort((a, b) => a - b);
}
