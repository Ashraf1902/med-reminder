/**
 * Date helpers for the dashboard. A dose belongs to the account's IANA zone,
 * not the browser's zone, so every range and clock label is computed there.
 * Daylight-saving gaps follow the same Temporal rules as the API generation.
 */
import { Temporal } from "@js-temporal/polyfill";

export const WEEKDAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 7, short: "Sun", long: "Sunday" },
] as const;

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(input: string): boolean {
  if (!ISO_DATE.test(input)) {
    return false;
  }
  const date = new Date(`${input}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === input;
}

export function todayIsoInZone(timeZone: string, now: Date = new Date()): string {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

export function addDaysIso(isoDate: string, days: number): string {
  return Temporal.PlainDate.from(isoDate).add({ days }).toString();
}

/** Absolute instants from local midnight to the next local midnight. */
export function dayRangeForIso(isoDate: string, timeZone: string): { from: Date; to: Date } {
  const start = Temporal.PlainDate.from(isoDate).toZonedDateTime(timeZone);
  const end = start.add({ days: 1 });
  return {
    from: new Date(start.epochMilliseconds),
    to: new Date(end.epochMilliseconds),
  };
}

/** The last `days` account-local days, including today. */
export function historyRange(
  days: number,
  timeZone: string,
  now: Date = new Date(),
): { from: Date; to: Date; startIso: string; endIso: string } {
  const endIso = todayIsoInZone(timeZone, now);
  const startIso = addDaysIso(endIso, -(days - 1));
  return {
    from: dayRangeForIso(startIso, timeZone).from,
    to: dayRangeForIso(endIso, timeZone).to,
    startIso,
    endIso,
  };
}

/** "21:45" in the account zone. */
export function formatClock(instant: string | Date, timeZone: string): string {
  const date = typeof instant === "string" ? new Date(instant) : instant;
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

/** "Monday 14 December" in the account zone. */
export function formatDayHeading(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone,
  }).format(date);
}

/** Hour (0-23) of the instant in the account zone, for a greeting. */
export function hourInZone(now: Date, timeZone: string): number {
  const part = new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    hourCycle: "h23",
    timeZone,
  })
    .formatToParts(now)
    .find((item) => item.type === "hour");
  const hour = Number(part?.value ?? "0") % 24;
  return Number.isFinite(hour) ? hour : 0;
}

/** "2026-12-14" -> "Mon 14 Dec 2026". Falls back to the raw value. */
export function formatIsoDate(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00.000Z`));
}

/** "14 Dec, 21:45" in the account zone. */
export function formatDateTime(instant: string, timeZone: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

export function dayKeyInZone(instant: string, timeZone: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

export function dayLabel(dayIso: string, timeZone: string, now: Date = new Date()): string {
  const today = todayIsoInZone(timeZone, now);
  if (dayIso === today) {
    return "Today";
  }
  if (dayIso === addDaysIso(today, -1)) {
    return "Yesterday";
  }
  return formatIsoDate(dayIso);
}

export interface DayGroup<T> {
  day: string;
  label: string;
  items: T[];
}

/** Newest day first; clock order inside a day (oldest first). */
export function groupByDay<T extends { scheduledAt: string }>(
  items: readonly T[],
  timeZone: string,
  now: Date = new Date(),
): DayGroup<T>[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const day = dayKeyInZone(item.scheduledAt, timeZone);
    const bucket = buckets.get(day);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(day, [item]);
    }
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, list]) => ({
      day,
      label: dayLabel(day, timeZone, now),
      items: [...list].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    }));
}

/** Accepts "08:00, 20:30" or "8:00" and returns normalised times, or null. */
export function parseTimesInput(input: string): string[] | null {
  const parts = input
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return null;
  }
  const times: string[] = [];
  for (const part of parts) {
    const match = /^(\d{1,2}):(\d{1,2})$/.exec(part);
    if (!match) {
      return null;
    }
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) {
      return null;
    }
    times.push(`${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}`);
  }
  return times;
}

export function formatTimesOfDay(times: readonly string[]): string {
  return [...times].sort().join(", ");
}

export function formatScheduleSummary(
  timesOfDay: readonly string[],
  daysOfWeek: readonly number[],
): string {
  const times = formatTimesOfDay(timesOfDay);
  if (daysOfWeek.length === 0) {
    return `${times} every day`;
  }
  const days = [...daysOfWeek]
    .sort((a, b) => a - b)
    .map((day) => WEEKDAYS.find((weekday) => weekday.value === day)?.short ?? "")
    .join(", ");
  return `${times} on ${days}`;
}
