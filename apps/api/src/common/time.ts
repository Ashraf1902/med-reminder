import { Temporal } from "@js-temporal/polyfill";

/** Local calendar date (YYYY-MM-DD) of an instant in an IANA zone. */
export function localDateString(instant: Date, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

export function parsePlainDate(value: string): Temporal.PlainDate {
  return Temporal.PlainDate.from(value);
}

/** Prisma stores @db.Date as UTC midnight; read it back as YYYY-MM-DD. */
export function dateColumnToIso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function isoToDateColumn(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/**
 * Converts a local date and "HH:mm" to a UTC instant in the given zone.
 * Temporal's default disambiguation ("compatible") moves a nonexistent time
 * forward by the DST gap, and picks the earlier instant for an ambiguous time.
 */
export function localTimeToInstant(date: Temporal.PlainDate, time: string, timeZone: string): Date {
  const zoned = date.toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from(time) });
  return new Date(Number(zoned.epochMilliseconds));
}

/** Every local date in [start, end], inclusive. Returns an empty list when start > end. */
export function eachPlainDate(
  start: Temporal.PlainDate,
  end: Temporal.PlainDate,
): Temporal.PlainDate[] {
  const dates: Temporal.PlainDate[] = [];
  for (let day = start; Temporal.PlainDate.compare(day, end) <= 0; day = day.add({ days: 1 })) {
    dates.push(day);
  }
  return dates;
}
