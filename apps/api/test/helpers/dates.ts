import { Temporal } from "@js-temporal/polyfill";

/** Local YYYY-MM-DD today in an IANA zone (defaults to the test users' zone). */
export function todayInZone(timeZone = "Africa/Cairo"): string {
  return Temporal.Now.instant().toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

export function addDays(value: string, days: number): string {
  return Temporal.PlainDate.from(value).add({ days }).toString();
}

/** ISO weekday: 1 = Monday ... 7 = Sunday. */
export function isoWeekday(value: string): number {
  return Temporal.PlainDate.from(value).dayOfWeek;
}
