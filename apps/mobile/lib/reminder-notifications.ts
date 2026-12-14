/**
 * Thin wrapper around expo-notifications. It is imported on every platform but
 * every native call is guarded: the web preview has no local notifications and
 * must still bundle and run.
 *
 * Reminders are local, so they fire with no network. Lock-screen copy is built
 * by the pure planner and hides the medicine name by default.
 */
import { Linking, Platform } from "react-native";
import type { NotificationResponse } from "expo-notifications";
import type { DoseNotificationPlan } from "./notification-plan";
import { DOSE_NOTIFICATION_PREFIX } from "./notification-plan";

export const REMINDER_CATEGORY = "dose-reminder";
export const TAKEN_ACTION_ID = "TAKEN";
export const OPEN_ACTION_ID = "OPEN";
const CHANNEL_ID = "doses";

export type ReminderPermission = "granted" | "denied" | "undetermined" | "unsupported";

export interface ReminderPermissionState {
  status: ReminderPermission;
  canAskAgain: boolean;
}

export type ExactAlarmState = "granted" | "denied" | "unsupported";

export function notificationsSupported(): boolean {
  return Platform.OS !== "web";
}

type NotificationsModule = typeof import("expo-notifications");

async function notifications(): Promise<NotificationsModule> {
  return import("expo-notifications");
}

function mapPermission(status: {
  granted: boolean;
  status: string;
  canAskAgain: boolean;
}): ReminderPermissionState {
  if (status.granted) {
    return { status: "granted", canAskAgain: status.canAskAgain };
  }
  return {
    status: status.status === "denied" ? "denied" : "undetermined",
    canAskAgain: status.canAskAgain,
  };
}

/** Registers the foreground handler, the Taken/Open actions and the channel. */
export async function configureReminders(): Promise<void> {
  if (!notificationsSupported()) {
    return;
  }
  const Notifications = await notifications();
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  await Notifications.setNotificationCategoryAsync(
    REMINDER_CATEGORY,
    [
      {
        identifier: TAKEN_ACTION_ID,
        buttonTitle: "Taken",
        // The take must reach the app even when it was killed; there is no
        // background-task support for notification actions here.
        options: { opensAppToForeground: true },
      },
      {
        identifier: OPEN_ACTION_ID,
        buttonTitle: "Open",
        options: { opensAppToForeground: true },
      },
    ],
    { previewPlaceholder: "Dose reminder" },
  );

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Dose reminders",
      importance: Notifications.AndroidImportance.HIGH,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#0f766e",
      sound: "default",
    });
  }
}

export async function getReminderPermission(): Promise<ReminderPermissionState> {
  if (!notificationsSupported()) {
    return { status: "unsupported", canAskAgain: false };
  }
  const Notifications = await notifications();
  return mapPermission(await Notifications.getPermissionsAsync());
}

export async function requestReminderPermission(): Promise<ReminderPermissionState> {
  if (!notificationsSupported()) {
    return { status: "unsupported", canAskAgain: false };
  }
  const Notifications = await notifications();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) {
    return mapPermission(current);
  }
  return mapPermission(
    await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    }),
  );
}

/**
 * Android 12+ may defer exact alarms unless the user allows them. Expo 58
 * exposes a dedicated check and a settings prompt, so the app can warn instead
 * of silently delivering reminders late.
 */
export async function getExactAlarmState(): Promise<ExactAlarmState> {
  if (!notificationsSupported() || Platform.OS !== "android") {
    return "unsupported";
  }
  const Notifications = await notifications();
  const status = await Notifications.getExactAlarmPermissionsAsync();
  return status.granted ? "granted" : "denied";
}

export async function requestExactAlarmState(): Promise<ExactAlarmState> {
  if (!notificationsSupported() || Platform.OS !== "android") {
    return "unsupported";
  }
  const Notifications = await notifications();
  const current = await Notifications.getExactAlarmPermissionsAsync();
  if (current.granted) {
    return "granted";
  }
  const result = await Notifications.requestExactAlarmPermissionsAsync();
  return result.granted ? "granted" : "denied";
}

/**
 * Replaces every dose notification we own. Other app notifications (none yet)
 * are left alone. Called on app open, after dose changes and after a sync.
 */
export async function scheduleDoseNotifications(plan: DoseNotificationPlan): Promise<void> {
  if (!notificationsSupported()) {
    return;
  }
  const Notifications = await notifications();
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    existing
      .filter((request) => request.identifier.startsWith(DOSE_NOTIFICATION_PREFIX))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
  );

  for (const item of plan.items) {
    await Notifications.scheduleNotificationAsync({
      identifier: item.identifier,
      content: {
        title: item.title,
        body: item.body,
        sound: "default",
        categoryIdentifier: REMINDER_CATEGORY,
        data: { doseIds: item.doseIds, kind: "dose" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(item.scheduledAt),
        channelId: CHANNEL_ID,
        // Time-critical medication reminders should not be deferred by Doze.
        // Without the exact-alarm permission Android falls back to best effort.
        ...(Platform.OS === "android" ? { delivery: "alarmClock" as const } : {}),
      },
    });
  }
}

export async function cancelDoseNotifications(): Promise<void> {
  if (!notificationsSupported()) {
    return;
  }
  const Notifications = await notifications();
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    existing
      .filter((request) => request.identifier.startsWith(DOSE_NOTIFICATION_PREFIX))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
  );
}

/** Opens the system page where a denied permission can be re-enabled. */
export async function openReminderSettings(): Promise<void> {
  await Linking.openSettings();
}

export async function addReminderResponseListener(
  handler: (response: ReminderResponse) => void,
): Promise<() => void> {
  if (!notificationsSupported()) {
    return () => undefined;
  }
  const Notifications = await notifications();
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    handler({
      actionIdentifier: response.actionIdentifier,
      doseIds: doseIdsFor(response),
      identifier: response.notification.request.identifier,
    });
  });
  return () => subscription.remove();
}

export interface ReminderResponse {
  actionIdentifier: string;
  doseIds: string[];
  /** The `dose:<minute>` scheduling identifier, used to ignore duplicates. */
  identifier: string;
}

function doseIdsFor(response: NotificationResponse): string[] {
  const data: unknown = response.notification.request.content.data;
  if (!data || typeof data !== "object" || !("doseIds" in data)) {
    return [];
  }
  const { doseIds } = data as { doseIds?: unknown };
  return Array.isArray(doseIds)
    ? doseIds.filter((value): value is string => typeof value === "string")
    : [];
}

/**
 * A notification that launches the app from a stopped state is not delivered
 * to the listener above, so the provider also reads this once on mount.
 */
export async function getLastReminderResponse(): Promise<ReminderResponse | null> {
  if (!notificationsSupported()) {
    return null;
  }
  const Notifications = await notifications();
  const response = await Notifications.getLastNotificationResponseAsync();
  if (!response) {
    return null;
  }
  return {
    actionIdentifier: response.actionIdentifier,
    doseIds: doseIdsFor(response),
    identifier: response.notification.request.identifier,
  };
}

export async function clearLastReminderResponse(): Promise<void> {
  if (!notificationsSupported()) {
    return;
  }
  const Notifications = await notifications();
  await Notifications.clearLastNotificationResponseAsync();
}
