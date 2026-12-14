/**
 * Constants and parsing shared by the web and native device storage modules.
 * Metro picks `device-storage.native.ts` on a phone and `device-storage.ts`
 * (localStorage) on web, so the phone-only SQLite import never enters the web
 * bundle.
 */
import { z } from "zod";
import type { QueuedTake } from "./offline-queue";

export const QUEUE_KEY = "med-reminder.pending-takes";
export const SHOW_NAME_KEY = "med-reminder.reminders.show-medicine-name";

export const queuedTakesSchema = z.array(
  z.object({
    doseId: z.string().min(1),
    takenAt: z.iso.datetime(),
  }),
);

export function parseQueue(raw: string | null): QueuedTake[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = queuedTakesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function userKey(userId: string): string {
  return `${QUEUE_KEY}.${userId}`;
}
