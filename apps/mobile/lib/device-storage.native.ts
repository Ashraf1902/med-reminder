/**
 * Phone implementation of device storage, using expo-sqlite. Metro selects
 * this file on Android and iOS; web uses the localStorage version in
 * `device-storage.ts`.
 *
 * Only dose ids, timestamps and one boolean preference are stored, never
 * medicine names or notes.
 */
import type { SQLiteDatabase } from "expo-sqlite";
import type { QueuedTakeStorage } from "./offline-queue";
import { SHOW_NAME_KEY } from "./device-storage-common";

let databasePromise: Promise<SQLiteDatabase> | null = null;

async function nativeDatabase(): Promise<SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const SQLite = await import("expo-sqlite");
      const database = await SQLite.openDatabaseAsync("med-reminder.db");
      await database.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS pending_takes (
          user_id TEXT NOT NULL,
          dose_id TEXT NOT NULL,
          taken_at TEXT NOT NULL,
          PRIMARY KEY (user_id, dose_id)
        );
        CREATE TABLE IF NOT EXISTS preferences (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);
      return database;
    })();
  }
  return databasePromise;
}

export const queuedTakeStorage: QueuedTakeStorage = {
  async list(userId) {
    const database = await nativeDatabase();
    const rows = await database.getAllAsync<{ dose_id: string; taken_at: string }>(
      "SELECT dose_id, taken_at FROM pending_takes WHERE user_id = ? ORDER BY taken_at ASC",
      [userId],
    );
    return rows.map((row) => ({ doseId: row.dose_id, takenAt: row.taken_at }));
  },
  async save(userId, takes) {
    const database = await nativeDatabase();
    await database.withTransactionAsync(async () => {
      await database.runAsync("DELETE FROM pending_takes WHERE user_id = ?", [userId]);
      for (const take of takes) {
        await database.runAsync(
          "INSERT INTO pending_takes (user_id, dose_id, taken_at) VALUES (?, ?, ?)",
          [userId, take.doseId, take.takenAt],
        );
      }
    });
  },
};

/** Default false: the lock screen should not reveal a medicine name. */
export async function readShowMedicineName(): Promise<boolean> {
  const database = await nativeDatabase();
  const row = await database.getAllAsync<{ value: string }>(
    "SELECT value FROM preferences WHERE key = ?",
    [SHOW_NAME_KEY],
  );
  return row[0]?.value === "true";
}

export async function writeShowMedicineName(value: boolean): Promise<void> {
  const database = await nativeDatabase();
  await database.runAsync(
    "INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [SHOW_NAME_KEY, value ? "true" : "false"],
  );
}
