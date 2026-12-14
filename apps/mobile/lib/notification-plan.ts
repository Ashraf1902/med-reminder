/**
 * Pure planner for local dose notifications. It has no Expo or React Native
 * imports so the 64-notification iOS budget, same-minute merging and the
 * lock-screen privacy default can be tested without a device.
 *
 * The API generates 14 days of doses ahead; the phone schedules the nearest
 * 60 of them. A dose at the same minute as another becomes one notification
 * that marks every dose in the group as taken.
 */
import type { Dose } from "@med/shared";
import { formatClock } from "./forms";

/** Every identifier we create starts with this, so we can cancel only ours. */
export const DOSE_NOTIFICATION_PREFIX = "dose:";
/** iOS keeps at most 64 pending requests; leave room for future categories. */
export const MAX_SCHEDULED_NOTIFICATIONS = 60;
export const NOTIFICATION_TITLE = "Dose reminder";

export interface DoseNotificationItem {
  identifier: string;
  scheduledAt: string;
  doseIds: string[];
  title: string;
  body: string;
}

export interface DoseNotificationPlan {
  items: DoseNotificationItem[];
  /** PENDING doses in the window, before same-minute merging. */
  dueCount: number;
  /** More notification times exist than the system budget allows. */
  truncated: boolean;
}

export interface NotificationPlanOptions {
  now?: Date;
  /** True only when the user opted in to the medicine name on the lock screen. */
  showMedicineName?: boolean;
  limit?: number;
  /** The account's IANA zone, used for the clock label in the body. */
  timeZone?: string;
  /** Doses already marked taken offline, so no reminder fires for them. */
  ignoredDoseIds?: readonly string[];
}

function namesFor(doses: readonly Dose[]): string {
  const names = [...new Set(doses.map((dose) => dose.medicineName))];
  if (names.length <= 2) {
    return names.join(" and ");
  }
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

function bodyFor(group: readonly Dose[], time: string, showMedicineName: boolean): string {
  if (group.length > 1) {
    const doseText = `${group.length} doses due`;
    return showMedicineName
      ? `${namesFor(group)} - ${doseText} at ${time}`
      : `${doseText} at ${time}`;
  }
  const dose = group[0];
  if (!dose) {
    return `A dose is due at ${time}`;
  }
  return showMedicineName
    ? `${dose.medicineName} - ${dose.doseText} at ${time}`
    : `${dose.doseText} at ${time}`;
}

export function buildNotificationPlan(
  doses: readonly Dose[],
  options: NotificationPlanOptions = {},
): DoseNotificationPlan {
  const now = options.now ?? new Date();
  const showMedicineName = options.showMedicineName ?? false;
  const limit = options.limit ?? MAX_SCHEDULED_NOTIFICATIONS;
  const nowMs = now.getTime();
  const ignored = new Set(options.ignoredDoseIds ?? []);

  const future = doses
    .filter((dose) => dose.status === "PENDING")
    .filter((dose) => !ignored.has(dose.id))
    .filter((dose) => {
      const at = new Date(dose.scheduledAt).getTime();
      return Number.isFinite(at) && at > nowMs;
    })
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

  const byMinute = new Map<number, Dose[]>();
  for (const dose of future) {
    const minute = Math.floor(new Date(dose.scheduledAt).getTime() / 60_000);
    const bucket = byMinute.get(minute);
    if (bucket) {
      bucket.push(dose);
    } else {
      byMinute.set(minute, [dose]);
    }
  }

  const minutes = [...byMinute.keys()].sort((a, b) => a - b);
  const selected = minutes.slice(0, limit);

  const items = selected.map((minute) => {
    const group = byMinute.get(minute) ?? [];
    const first = group[0];
    const scheduledAt = first?.scheduledAt ?? new Date(minute * 60_000).toISOString();
    const time = formatClock(scheduledAt, "en-GB", options.timeZone);
    return {
      identifier: `${DOSE_NOTIFICATION_PREFIX}${minute}`,
      scheduledAt,
      doseIds: group.map((dose) => dose.id),
      title: NOTIFICATION_TITLE,
      body: bodyFor(group, time, showMedicineName),
    };
  });

  return {
    items,
    dueCount: future.length,
    truncated: minutes.length > limit,
  };
}
