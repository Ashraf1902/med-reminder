/**
 * Web implementation of device storage. A browser has no SQLite here, so the
 * offline queue and the privacy preference live in localStorage. Native builds
 * use `device-storage.native.ts` instead.
 */
import type { QueuedTake, QueuedTakeStorage } from "./offline-queue";
import { parseQueue, SHOW_NAME_KEY, userKey } from "./device-storage-common";

function readLocal(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Storage can be disabled; the queue then only lasts for this session.
  }
}

export const queuedTakeStorage: QueuedTakeStorage = {
  async list(userId) {
    return parseQueue(readLocal(userKey(userId)));
  },
  async save(userId, takes: QueuedTake[]) {
    writeLocal(userKey(userId), JSON.stringify(takes));
  },
};

/** Default false: the lock screen should not reveal a medicine name. */
export async function readShowMedicineName(): Promise<boolean> {
  return readLocal(SHOW_NAME_KEY) === "true";
}

export async function writeShowMedicineName(value: boolean): Promise<void> {
  writeLocal(SHOW_NAME_KEY, value ? "true" : "false");
}
