import type { Dose } from "@med/shared";
import { describe, expect, it } from "vitest";
import { ApiError } from "./api-client";
import {
  dequeueTake,
  enqueueTake,
  pendingTakesByDose,
  syncQueuedTakes,
  upsertQueuedTake,
  type QueuedTake,
  type QueuedTakeStorage,
} from "./offline-queue";

function memoryStorage(initial: QueuedTake[] = []): QueuedTakeStorage & {
  items: QueuedTake[];
} {
  const state = {
    items: [...initial],
    async list() {
      return [...state.items];
    },
    async save(_userId: string, takes: QueuedTake[]) {
      state.items = [...takes];
    },
  };
  return state;
}

function takenDose(id: string): Dose {
  return {
    id,
    medicineId: "medicine-1",
    medicineName: "Amoxicillin",
    scheduleId: "schedule-1",
    scheduledAt: "2026-12-13T18:00:00.000Z",
    status: "TAKEN",
    takenAt: "2026-12-13T18:05:00.000Z",
    doseText: "1 capsule",
  };
}

describe("queued takes", () => {
  it("replaces a duplicate dose and keeps the queue in taken order", () => {
    const first = upsertQueuedTake([], { doseId: "a", takenAt: "2026-12-13T18:05:00.000Z" });
    const second = upsertQueuedTake(first, {
      doseId: "b",
      takenAt: "2026-12-13T18:01:00.000Z",
    });
    const replaced = upsertQueuedTake(second, {
      doseId: "a",
      takenAt: "2026-12-13T18:09:00.000Z",
    });

    expect(replaced).toEqual([
      { doseId: "b", takenAt: "2026-12-13T18:01:00.000Z" },
      { doseId: "a", takenAt: "2026-12-13T18:09:00.000Z" },
    ]);
  });

  it("enqueues and removes one dose through storage", async () => {
    const storage = memoryStorage();
    await enqueueTake(storage, "user-1", "dose-1", "2026-12-13T18:05:00.000Z");
    expect(await storage.list("user-1")).toEqual([
      { doseId: "dose-1", takenAt: "2026-12-13T18:05:00.000Z" },
    ]);

    await dequeueTake(storage, "user-1", "dose-1");
    expect(await storage.list("user-1")).toEqual([]);
  });

  it("indexes queued takes by dose for the optimistic UI", () => {
    expect(
      pendingTakesByDose([
        { doseId: "a", takenAt: "2026-12-13T18:05:00.000Z" },
        { doseId: "b", takenAt: "2026-12-13T18:06:00.000Z" },
      ]),
    ).toEqual({
      a: "2026-12-13T18:05:00.000Z",
      b: "2026-12-13T18:06:00.000Z",
    });
  });
});

describe("syncQueuedTakes", () => {
  it("replays every take with its original timestamp and clears the queue", async () => {
    const storage = memoryStorage([
      { doseId: "a", takenAt: "2026-12-13T18:05:00.000Z" },
      { doseId: "b", takenAt: "2026-12-13T18:06:00.000Z" },
    ]);
    const calls: { id: string; takenAt?: string }[] = [];

    const result = await syncQueuedTakes(storage, "user-1", {
      async takeDose(id, takenAt) {
        calls.push({ id, takenAt });
        return takenDose(id);
      },
    });

    expect(calls).toEqual([
      { id: "a", takenAt: "2026-12-13T18:05:00.000Z" },
      { id: "b", takenAt: "2026-12-13T18:06:00.000Z" },
    ]);
    expect(result).toEqual({ synced: 2, dropped: 0, remaining: [], stoppedByError: false });
    expect(await storage.list("user-1")).toEqual([]);
  });

  it("stops at a network failure and keeps the unsent takes", async () => {
    const storage = memoryStorage([
      { doseId: "a", takenAt: "2026-12-13T18:05:00.000Z" },
      { doseId: "b", takenAt: "2026-12-13T18:06:00.000Z" },
      { doseId: "c", takenAt: "2026-12-13T18:07:00.000Z" },
    ]);
    const calls: string[] = [];

    const result = await syncQueuedTakes(storage, "user-1", {
      async takeDose(id) {
        calls.push(id);
        if (id === "b") {
          throw new ApiError(0, "NETWORK", "Can't reach the server.");
        }
        return takenDose(id);
      },
    });

    expect(calls).toEqual(["a", "b"]);
    expect(result.synced).toBe(1);
    expect(result.stoppedByError).toBe(true);
    expect(result.remaining.map((item) => item.doseId)).toEqual(["b", "c"]);
    expect((await storage.list("user-1")).map((item) => item.doseId)).toEqual(["b", "c"]);
  });

  it("drops a deleted dose and continues", async () => {
    const storage = memoryStorage([
      { doseId: "gone", takenAt: "2026-12-13T18:05:00.000Z" },
      { doseId: "ok", takenAt: "2026-12-13T18:06:00.000Z" },
    ]);

    const result = await syncQueuedTakes(storage, "user-1", {
      async takeDose(id) {
        if (id === "gone") {
          throw new ApiError(404, "DOSE_NOT_FOUND", "Dose not found");
        }
        return takenDose(id);
      },
    });

    expect(result).toEqual({ synced: 1, dropped: 1, remaining: [], stoppedByError: false });
    expect(await storage.list("user-1")).toEqual([]);
  });

  it("keeps the queue when the session expired", async () => {
    const storage = memoryStorage([{ doseId: "a", takenAt: "2026-12-13T18:05:00.000Z" }]);

    const result = await syncQueuedTakes(storage, "user-1", {
      async takeDose() {
        throw new ApiError(401, "UNAUTHORIZED", "Sign in again");
      },
    });

    expect(result.stoppedByError).toBe(true);
    expect((await storage.list("user-1")).map((item) => item.doseId)).toEqual(["a"]);
  });
});
