/**
 * Browser API client for the dashboard. Every response is validated with the
 * shared Zod schemas, the access token is attached as a bearer token and a 401
 * triggers one single-flight refresh before the request is retried.
 *
 * Phase 6 keeps the refresh token in localStorage, matching the Expo web
 * preview. Moving browser sessions to httpOnly cookies is part of the Phase 7
 * security checklist and is isolated behind this module's storage adapter.
 */
import {
  adherenceStatsSchema,
  authResponseSchema,
  doseSchema,
  errorResponseSchema,
  medicineSchema,
  paginatedDosesSchema,
  paginatedMedicinesSchema,
  publicUserSchema,
  type AdherenceStats,
  type AuthResponse,
  type CreateMedicineInput,
  type Dose,
  type DoseStatus,
  type LoginInput,
  type Medicine,
  type PaginatedDoses,
  type PaginatedMedicines,
  type PublicUser,
  type ScheduleInput,
  type UpdateMeInput,
  type UpdateMedicineInput,
} from "@med/shared";
import type { ZodType } from "zod";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1").replace(
  /\/$/,
  "",
);

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class SessionExpiredError extends Error {
  constructor() {
    super("Your session expired. Sign in again.");
    this.name = "SessionExpiredError";
  }
}

export interface StoredSession {
  tokens: AuthResponse["tokens"];
  user: PublicUser;
}

export interface SessionStore {
  load(): StoredSession | null;
  save(session: StoredSession | null): void;
}

export interface ApiClient {
  login(input: LoginInput): Promise<AuthResponse>;
  logout(): Promise<void>;
  getMe(): Promise<PublicUser>;
  updateMe(input: UpdateMeInput): Promise<PublicUser>;
  deleteMe(): Promise<void>;
  replaceUser(user: PublicUser): void;
  listMedicines(limit?: number): Promise<PaginatedMedicines>;
  getMedicine(id: string): Promise<Medicine>;
  createMedicine(input: CreateMedicineInput): Promise<Medicine>;
  updateMedicine(id: string, input: UpdateMedicineInput): Promise<Medicine>;
  deleteMedicine(id: string): Promise<void>;
  setSchedule(id: string, input: ScheduleInput): Promise<Medicine>;
  listDoses(params: {
    from: Date;
    to: Date;
    status?: DoseStatus;
    medicineId?: string;
    limit?: number;
    offset?: number;
  }): Promise<PaginatedDoses>;
  takeDose(id: string): Promise<Dose>;
  undoDose(id: string): Promise<Dose>;
  adherence(from: Date, to: Date): Promise<AdherenceStats>;
}

export function createApiClient(options: {
  store: SessionStore;
  onSessionExpired?: () => void;
}): ApiClient {
  const { store } = options;
  let refreshPromise: Promise<StoredSession> | null = null;

  function expired(): never {
    store.save(null);
    options.onSessionExpired?.();
    throw new SessionExpiredError();
  }

  async function refreshSession(): Promise<StoredSession> {
    if (refreshPromise) {
      return refreshPromise;
    }
    const current = store.load();
    if (!current) {
      throw new SessionExpiredError();
    }
    refreshPromise = (async () => {
      let response: Response;
      try {
        response = await fetch(`${API_URL}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ refreshToken: current.tokens.refreshToken }),
        });
      } catch {
        throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection.");
      }
      if (!response.ok) {
        expired();
      }
      const parsed = authResponseSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) {
        expired();
      }
      store.save(parsed.data);
      return parsed.data;
    })().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  async function perform(
    path: string,
    init: { method?: string; body?: unknown },
    auth = true,
    retried = false,
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const session = store.load();
    if (auth) {
      if (!session) {
        throw new SessionExpiredError();
      }
      headers.Authorization = `Bearer ${session.tokens.accessToken}`;
    }

    let response: Response;
    try {
      response = await fetch(`${API_URL}${path}`, {
        method: init.method ?? "GET",
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      });
    } catch {
      throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection.");
    }

    if (response.status === 401 && auth && !retried) {
      await refreshSession();
      return perform(path, init, auth, true);
    }
    return response;
  }

  async function readError(response: Response): Promise<ApiError> {
    const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
    return parsed.success
      ? new ApiError(response.status, parsed.data.code, parsed.data.message, parsed.data.details)
      : new ApiError(response.status, "HTTP_ERROR", `The request failed (${response.status}).`);
  }

  async function requestJson<T>(
    path: string,
    init: { method?: string; body?: unknown },
    schema: ZodType<T>,
  ): Promise<T> {
    const response = await perform(path, init);
    if (!response.ok) {
      throw await readError(response);
    }
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      throw new ApiError(
        response.status,
        "INVALID_RESPONSE",
        "The server sent an unexpected response.",
      );
    }
    return parsed.data;
  }

  async function requestVoid(
    path: string,
    init: { method?: string; body?: unknown },
  ): Promise<void> {
    const response = await perform(path, init);
    if (!response.ok) {
      throw await readError(response);
    }
  }

  return {
    async login(input) {
      const response = await perform("/auth/login", { method: "POST", body: input }, false);
      if (!response.ok) {
        throw await readError(response);
      }
      const parsed = authResponseSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) {
        throw new ApiError(
          response.status,
          "INVALID_RESPONSE",
          "The server sent an unexpected response.",
        );
      }
      store.save(parsed.data);
      return parsed.data;
    },

    async logout() {
      const session = store.load();
      if (session) {
        try {
          await perform(
            "/auth/logout",
            { method: "POST", body: { refreshToken: session.tokens.refreshToken } },
            false,
          );
        } catch {
          // Signing out locally must work even when the server is unreachable.
        }
      }
      store.save(null);
    },

    getMe: () => requestJson("/me", {}, publicUserSchema),

    updateMe: (input) => requestJson("/me", { method: "PATCH", body: input }, publicUserSchema),

    deleteMe: () => requestVoid("/me", { method: "DELETE" }),

    replaceUser(user) {
      const session = store.load();
      if (session) {
        store.save({ tokens: session.tokens, user });
      }
    },

    listMedicines: (limit = 200) =>
      requestJson(`/medicines?limit=${limit}`, {}, paginatedMedicinesSchema),

    getMedicine: (id) => requestJson(`/medicines/${encodeURIComponent(id)}`, {}, medicineSchema),

    createMedicine: (input) =>
      requestJson("/medicines", { method: "POST", body: input }, medicineSchema),

    updateMedicine: (id, input) =>
      requestJson(
        `/medicines/${encodeURIComponent(id)}`,
        { method: "PATCH", body: input },
        medicineSchema,
      ),

    deleteMedicine: (id) =>
      requestVoid(`/medicines/${encodeURIComponent(id)}`, { method: "DELETE" }),

    setSchedule: (id, input) =>
      requestJson(
        `/medicines/${encodeURIComponent(id)}/schedule`,
        { method: "PUT", body: input },
        medicineSchema,
      ),

    listDoses: ({ from, to, status, medicineId, limit = 100, offset = 0 }) => {
      const params = new URLSearchParams({
        from: from.toISOString(),
        to: to.toISOString(),
        limit: String(limit),
        offset: String(offset),
      });
      if (status) {
        params.set("status", status);
      }
      if (medicineId) {
        params.set("medicineId", medicineId);
      }
      return requestJson(`/doses?${params.toString()}`, {}, paginatedDosesSchema);
    },

    takeDose: (id) =>
      requestJson(
        `/doses/${encodeURIComponent(id)}/take`,
        { method: "POST", body: {} },
        doseSchema,
      ),

    undoDose: (id) =>
      requestJson(
        `/doses/${encodeURIComponent(id)}/undo`,
        { method: "POST", body: {} },
        doseSchema,
      ),

    adherence: (from, to) =>
      requestJson(
        `/stats/adherence?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(
          to.toISOString(),
        )}`,
        {},
        adherenceStatsSchema,
      ),
  };
}
