/**
 * Owns everything that makes reminders work inside the signed-in app:
 * permission, the nearest-60 local notification queue, lock-screen privacy,
 * the offline "Taken" queue and the Taken/Open notification actions.
 *
 * Screens read this context instead of calling expo-notifications directly, so
 * the web preview stays functional and the policy lives in one place.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "./api-client";
import { addDaysIso, dayRangeForIso, todayIsoInZone } from "./forms";
import { buildNotificationPlan, type DoseNotificationPlan } from "./notification-plan";
import { dequeueTake, enqueueTake, pendingTakesByDose, syncQueuedTakes } from "./offline-queue";
import { queuedTakeStorage, readShowMedicineName, writeShowMedicineName } from "./device-storage";
import {
  addReminderResponseListener,
  cancelDoseNotifications,
  clearLastReminderResponse,
  configureReminders,
  getExactAlarmState,
  getLastReminderResponse,
  getReminderPermission,
  notificationsSupported,
  openReminderSettings,
  requestExactAlarmState,
  requestReminderPermission,
  scheduleDoseNotifications,
  TAKEN_ACTION_ID,
  type ExactAlarmState,
  type ReminderPermissionState,
  type ReminderResponse,
} from "./reminder-notifications";
import { useSession } from "./session";

interface RemindersContextValue {
  /** Local notifications exist only on a phone, not in the web preview. */
  supported: boolean;
  permission: ReminderPermissionState;
  /** Android exact-alarm access; "unsupported" on iOS, web and old Android. */
  exactAlarm: ExactAlarmState;
  scheduledCount: number;
  dueCount: number;
  /** More upcoming dose times than the platform can keep scheduled. */
  truncated: boolean;
  reminderError: string | null;
  enableReminders(): Promise<void>;
  enableExactAlarms(): Promise<void>;
  openSettings(): Promise<void>;
  showMedicineName: boolean;
  setShowMedicineName(value: boolean): Promise<void>;
  /** doseId -> local takenAt for takes still waiting for the API. */
  pendingTakes: Record<string, string>;
  pendingCount: number;
  syncing: boolean;
  /** Writes through the API, or queues when the device is offline. */
  recordTake(doseId: string, takenAt?: string): Promise<"synced" | "queued">;
  undoTake(doseId: string): Promise<void>;
  syncNow(): Promise<void>;
  refreshPermission(): Promise<void>;
}

const RemindersContext = createContext<RemindersContextValue | null>(null);

function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

export function RemindersProvider({ children }: { children: ReactNode }) {
  const { client, user } = useSession();
  const queryClient = useQueryClient();
  const supported = notificationsSupported();

  const [permission, setPermission] = useState<ReminderPermissionState>(() =>
    supported
      ? { status: "undetermined", canAskAgain: true }
      : { status: "unsupported", canAskAgain: false },
  );
  const [exactAlarm, setExactAlarm] = useState<ExactAlarmState>("unsupported");
  const [showMedicineName, setShowNameState] = useState(false);
  const [pendingTakes, setPendingTakes] = useState<Record<string, string>>({});
  const [syncing, setSyncing] = useState(false);
  const [scheduledCount, setScheduledCount] = useState(0);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const zone = user?.timezone ?? "UTC";
  const userId = user?.id;

  const upcoming = useQuery({
    queryKey: ["doses", "upcoming", userId, zone],
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: async () => {
      const now = new Date();
      const today = todayIsoInZone(zone, now);
      const to = dayRangeForIso(addDaysIso(today, 14), zone).to;
      return client.listDoses(new Date(now.getTime() - 60_000), to, "PENDING");
    },
  });

  const plan = useMemo<DoseNotificationPlan>(
    () =>
      buildNotificationPlan(upcoming.data?.items ?? [], {
        showMedicineName,
        timeZone: zone,
        // A take saved offline must not remind again on the next refill.
        ignoredDoseIds: Object.keys(pendingTakes),
      }),
    [pendingTakes, showMedicineName, upcoming.data, zone],
  );

  const loadPending = useCallback(async () => {
    if (!userId) {
      setPendingTakes({});
      return;
    }
    setPendingTakes(pendingTakesByDose(await queuedTakeStorage.list(userId)));
  }, [userId]);

  const refreshPermission = useCallback(async () => {
    if (!supported) {
      return;
    }
    try {
      setPermission(await getReminderPermission());
      setExactAlarm(await getExactAlarmState());
    } catch {
      setReminderError("Reminder permission could not be read on this device.");
    }
  }, [supported]);

  const syncNow = useCallback(async () => {
    if (!userId || syncingRef.current) {
      return;
    }
    syncingRef.current = true;
    setSyncing(true);
    try {
      const result = await syncQueuedTakes(queuedTakeStorage, userId, client);
      setPendingTakes(pendingTakesByDose(result.remaining));
      if (result.synced > 0) {
        await queryClient.invalidateQueries({ queryKey: ["doses"] });
        await queryClient.invalidateQueries({ queryKey: ["stats"] });
      }
      if (result.stoppedByError) {
        setReminderError("Some dose actions are still waiting to sync.");
      } else {
        setReminderError(null);
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [client, queryClient, userId]);

  const recordTake = useCallback(
    async (doseId: string, takenAt = new Date().toISOString()) => {
      if (!userId) {
        throw new Error("Not signed in");
      }
      try {
        await client.takeDose(doseId, takenAt);
        setPendingTakes(pendingTakesByDose(await dequeueTake(queuedTakeStorage, userId, doseId)));
        return "synced" as const;
      } catch (error) {
        if (!isNetworkError(error)) {
          throw error;
        }
        setPendingTakes(
          pendingTakesByDose(await enqueueTake(queuedTakeStorage, userId, doseId, takenAt)),
        );
        return "queued" as const;
      }
    },
    [client, userId],
  );

  const undoTake = useCallback(
    async (doseId: string) => {
      if (!userId) {
        return;
      }
      const queued = await queuedTakeStorage.list(userId);
      if (queued.some((item) => item.doseId === doseId)) {
        setPendingTakes(pendingTakesByDose(await dequeueTake(queuedTakeStorage, userId, doseId)));
        return;
      }
      await client.undoDose(doseId);
    },
    [client, userId],
  );

  const enableReminders = useCallback(async () => {
    if (!supported) {
      return;
    }
    try {
      await configureReminders();
      setPermission(await requestReminderPermission());
      setExactAlarm(await getExactAlarmState());
      setReminderError(null);
    } catch {
      setReminderError("Reminders could not be enabled on this device.");
    }
  }, [supported]);

  const enableExactAlarms = useCallback(async () => {
    if (!supported) {
      return;
    }
    try {
      setExactAlarm(await requestExactAlarmState());
    } catch {
      setReminderError("The exact-alarm setting could not be opened on this device.");
    }
  }, [supported]);

  const setShowMedicineName = useCallback(async (value: boolean) => {
    setShowNameState(value);
    await writeShowMedicineName(value);
  }, []);

  // One-time setup and the current permission; the OS prompt is shown from the
  // "Turn on reminders" action, not on first launch.
  useEffect(() => {
    if (!userId || !supported) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        await configureReminders();
        const current = await getReminderPermission();
        const exact = await getExactAlarmState();
        if (!cancelled) {
          setPermission(current);
          setExactAlarm(exact);
        }
      } catch {
        if (!cancelled) {
          setReminderError("Reminders could not be configured on this device.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supported, userId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await readShowMedicineName();
      if (!cancelled) {
        setShowNameState(stored);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  // Refill the nearest-60 queue whenever the doses, privacy setting, zone or
  // permission change. The plan also feeds the "open the app" warning.
  useEffect(() => {
    if (!supported || permission.status !== "granted" || !upcoming.data) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        await scheduleDoseNotifications(plan);
        if (!cancelled) {
          setScheduledCount(plan.items.length);
          setReminderError(null);
        }
      } catch {
        if (!cancelled) {
          setReminderError("Reminders could not be scheduled on this device.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [permission.status, plan, supported, upcoming.data]);

  // Coming back to the app refreshes doses, permission and unsent takes.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["doses"] });
      void refreshPermission();
      void loadPending();
      void syncNow();
    });
    return () => subscription.remove();
  }, [loadPending, queryClient, refreshPermission, syncNow]);

  // "Taken" marks every dose merged into that minute; "Open" and a normal tap
  // land on Today. The last response is also read on mount because a cold start
  // from a notification is not delivered to the listener.
  const recordTakeRef = useRef(recordTake);
  recordTakeRef.current = recordTake;
  useEffect(() => {
    let cancelled = false;
    let remove: (() => void) | undefined;
    const handled = new Set<string>();

    const handleResponse = (response: ReminderResponse) => {
      if (handled.has(response.identifier)) {
        return;
      }
      handled.add(response.identifier);

      if (response.actionIdentifier === TAKEN_ACTION_ID && response.doseIds.length > 0) {
        void (async () => {
          for (const doseId of response.doseIds) {
            try {
              await recordTakeRef.current(doseId);
            } catch {
              // A rejected take (for example a deleted dose) needs no retry.
            }
          }
          await queryClient.invalidateQueries({ queryKey: ["doses"] });
          await queryClient.invalidateQueries({ queryKey: ["stats"] });
        })();
        return;
      }
      router.push("/");
    };

    void addReminderResponseListener(handleResponse).then(async (unsubscribe) => {
      if (cancelled) {
        unsubscribe();
        return;
      }
      remove = unsubscribe;
      try {
        const last = await getLastReminderResponse();
        if (last && !cancelled) {
          await clearLastReminderResponse();
          handleResponse(last);
        }
      } catch {
        // The notification response is optional; the app still opens normally.
      }
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [queryClient]);

  // Signing out removes medical timing from the lock screen. The provider is
  // unmounted by the app layout on sign-out, so cancellation also runs there.
  useEffect(() => {
    if (!userId) {
      setScheduledCount(0);
      setPendingTakes({});
      if (supported) {
        void cancelDoseNotifications();
      }
    }
  }, [supported, userId]);

  useEffect(() => {
    if (!supported) {
      return;
    }
    return () => {
      void cancelDoseNotifications();
    };
  }, [supported]);

  const value = useMemo<RemindersContextValue>(
    () => ({
      supported,
      permission,
      exactAlarm,
      scheduledCount,
      dueCount: plan.dueCount,
      truncated: plan.truncated,
      reminderError,
      enableReminders,
      enableExactAlarms,
      openSettings: openReminderSettings,
      showMedicineName,
      setShowMedicineName,
      pendingTakes,
      pendingCount: Object.keys(pendingTakes).length,
      syncing,
      recordTake,
      undoTake,
      syncNow,
      refreshPermission,
    }),
    [
      enableExactAlarms,
      enableReminders,
      exactAlarm,
      pendingTakes,
      permission,
      plan,
      recordTake,
      reminderError,
      scheduledCount,
      setShowMedicineName,
      showMedicineName,
      supported,
      syncing,
      syncNow,
      undoTake,
      refreshPermission,
    ],
  );

  return <RemindersContext.Provider value={value}>{children}</RemindersContext.Provider>;
}

export function useReminders(): RemindersContextValue {
  const value = useContext(RemindersContext);
  if (!value) {
    throw new Error("useReminders must be used inside RemindersProvider");
  }
  return value;
}
