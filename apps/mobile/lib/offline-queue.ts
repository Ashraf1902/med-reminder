/**
 * The offline "Taken" queue. A dose marked taken without a connection is kept
 * on the device with the time the user actually tapped, then replayed when the
 * API is reachable. The API lets a valid takenAt turn a MISSED dose into TAKEN,
 * so a late sync does not lose the action.
 *
 * The storage adapter is injected: SQLite on a phone, localStorage on web, and
 * a fake in tests. Only dose ids and timestamps are stored, never medicine
 * names or notes.
 */
import type { Dose } from "@med/shared";
import { ApiError } from "./api-client";

export interface QueuedTake {
  doseId: string;
  /** ISO instant of the tap, sent to POST /doses/:id/take. */
  takenAt: string;
}

export interface QueuedTakeStorage {
  list(userId: string): Promise<QueuedTake[]>;
  save(userId: string, takes: QueuedTake[]): Promise<void>;
}

export interface QueuedTakeClient {
  takeDose(id: string, takenAt?: string): Promise<Dose>;
}

export interface SyncQueuedTakesResult {
  synced: number;
  /** Entries the API will never accept, such as a deleted dose. */
  dropped: number;
  remaining: QueuedTake[];
  /** A network or server failure stopped the replay; try again later. */
  stoppedByError: boolean;
}

/** Adds or replaces one dose so a double tap cannot queue it twice. */
export function upsertQueuedTake(takes: readonly QueuedTake[], take: QueuedTake): QueuedTake[] {
  return [...takes.filter((item) => item.doseId !== take.doseId), take].sort((a, b) =>
    a.takenAt.localeCompare(b.takenAt),
  );
}

export async function enqueueTake(
  storage: QueuedTakeStorage,
  userId: string,
  doseId: string,
  takenAt: string,
): Promise<QueuedTake[]> {
  const next = upsertQueuedTake(await storage.list(userId), { doseId, takenAt });
  await storage.save(userId, next);
  return next;
}

export async function dequeueTake(
  storage: QueuedTakeStorage,
  userId: string,
  doseId: string,
): Promise<QueuedTake[]> {
  const next = (await storage.list(userId)).filter((item) => item.doseId !== doseId);
  await storage.save(userId, next);
  return next;
}

/** Dose id -> local takenAt, for painting an optimistic "taken" state. */
export function pendingTakesByDose(takes: readonly QueuedTake[]): Record<string, string> {
  return Object.fromEntries(takes.map((take) => [take.doseId, take.takenAt]));
}

function isPermanentRejection(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 400 || error.status === 404 || error.status === 410)
  );
}

/**
 * Replays the queue in order and stops at the first network or server failure,
 * keeping the rest for the next attempt. Invalid or deleted doses are dropped:
 * retrying them could never succeed.
 */
export async function syncQueuedTakes(
  storage: QueuedTakeStorage,
  userId: string,
  client: QueuedTakeClient,
): Promise<SyncQueuedTakesResult> {
  const queued = await storage.list(userId);
  let synced = 0;
  let dropped = 0;

  for (let index = 0; index < queued.length; index += 1) {
    const take = queued[index];
    if (!take) {
      continue;
    }
    try {
      await client.takeDose(take.doseId, take.takenAt);
      synced += 1;
    } catch (error) {
      if (isPermanentRejection(error)) {
        dropped += 1;
        continue;
      }
      const remaining = queued.slice(index);
      await storage.save(userId, remaining);
      return { synced, dropped, remaining, stoppedByError: true };
    }
  }

  await storage.save(userId, []);
  return { synced, dropped, remaining: [], stoppedByError: false };
}
