/**
 * History helpers for the dose list. Pure functions so the day grouping and
 * the range presets can be tested without a device; every label uses the
 * account time zone, matching Today and the API.
 */
import type { Dose } from "@med/shared";
import { Temporal } from "@js-temporal/polyfill";
import { addDaysIso, dayRangeForIso, formatClock, formatIsoDate, todayIsoInZone } from "./forms";

export const HISTORY_RANGE_DAYS = [7, 30] as const;
export type HistoryRangeDays = (typeof HISTORY_RANGE_DAYS)[number];

export type HistoryStatus = "ALL" | "PENDING" | "TAKEN" | "MISSED";

export const HISTORY_STATUS_OPTIONS: { value: HistoryStatus; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "TAKEN", label: "Taken" },
  { value: "MISSED", label: "Missed" },
  { value: "PENDING", label: "Pending" },
];

export interface HistoryRange {
  from: Date;
  to: Date;
  startIso: string;
}

/** The last `days` account-local days, including today. */
export function historyRange(
  days: HistoryRangeDays,
  timeZone: string,
  now: Date = new Date(),
): HistoryRange {
  const today = todayIsoInZone(timeZone, now);
  const startIso = addDaysIso(today, -(days - 1));
  return {
    from: dayRangeForIso(startIso, timeZone).from,
    to: dayRangeForIso(today, timeZone).to,
    startIso,
  };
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

export interface HistoryDayGroup {
  day: string;
  label: string;
  doses: Dose[];
}

export function historyDayLabel(day: string, timeZone: string, now: Date = new Date()): string {
  const today = todayIsoInZone(timeZone, now);
  if (day === today) {
    return "Today";
  }
  if (day === addDaysIso(today, -1)) {
    return "Yesterday";
  }
  return formatIsoDate(day);
}

/** Newest day first, clock order inside each day. */
export function groupDosesByDay(
  doses: readonly Dose[],
  timeZone: string,
  now: Date = new Date(),
): HistoryDayGroup[] {
  const buckets = new Map<string, Dose[]>();
  for (const dose of doses) {
    const day = dayKeyInZone(dose.scheduledAt, timeZone);
    const bucket = buckets.get(day);
    if (bucket) {
      bucket.push(dose);
    } else {
      buckets.set(day, [dose]);
    }
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => ({
      day,
      label: historyDayLabel(day, timeZone, now),
      doses: [...items].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    }));
}

/** "21:45 · 1 capsule" for one row; kept here so the screen stays thin. */
export function historyDoseLine(dose: Dose, timeZone: string): string {
  return `${formatClock(dose.scheduledAt, "en-GB", timeZone)} · ${dose.doseText}`;
}
