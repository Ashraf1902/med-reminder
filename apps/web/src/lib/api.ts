/**
 * Browser API client for the dashboard. Authentication uses httpOnly cookies
 * set by `/auth/web/*`; page scripts never see an access or refresh token. A
 * 401 triggers one single-flight cookie refresh and one retry. The CSRF token
 * is a readable cookie echoed in `X-CSRF-Token` for unsafe requests.
 */
import {
  adherenceStatsSchema,
  doseSchema,
  errorResponseSchema,
  medicineSchema,
  paginatedDosesSchema,
  paginatedMedicinesSchema,
  publicUserSchema,
  sessionResponseSchema,
  type AdherenceStats,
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
const CSRF_COOKIE = "med_csrf";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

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

export interface ApiClient {
  login(input: LoginInput): Promise<PublicUser>;
  logout(): Promise<void>;
  getMe(): Promise<PublicUser>;
  updateMe(input: UpdateMeInput): Promise<PublicUser>;
  deleteMe(): Promise<void>;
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

/** Reads the non-httpOnly double-submit token; absent before login. */
export function readCsrfToken(): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${CSRF_COOKIE}=`)) {
      try {
        return decodeURIComponent(trimmed.slice(CSRF_COOKIE.length + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function createApiClient(
  options: {
    onSessionExpired?: () => void;
  } = {},
): ApiClient {
  let refreshPromise: Promise<void> | null = null;

  function expired(): never {
    options.onSessionExpired?.();
    throw new SessionExpiredError();
  }

  async function fetchApi(path: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(`${API_URL}${path}`, {
        ...init,
        // The session lives in cookies on the API origin.
        credentials: "include",
      });
    } catch {
      throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection.");
    }
  }

  async function refreshSession(): Promise<void> {
    if (refreshPromise) {
      return refreshPromise;
    }
    refreshPromise = (async () => {
      const headers: Record<string, string> = {
        Accept: "application/json",
        "Content-Type": "application/json",
      };
      const csrf = readCsrfToken();
      if (csrf) {
        headers["X-CSRF-Token"] = csrf;
      }
      const response = await fetchApi("/auth/web/refresh", { method: "POST", headers });
      if (response.status === 401 || response.status === 403) {
        expired();
      }
      if (!response.ok) {
        throw await readError(response);
      }
      const parsed = sessionResponseSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) {
        throw new ApiError(
          response.status,
          "INVALID_RESPONSE",
          "The server sent an unexpected response.",
        );
      }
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
    const method = (init.method ?? "GET").toUpperCase();
    const headers: Record<string, string> = { Accept: "application/json" };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (!SAFE_METHODS.has(method)) {
      const csrf = readCsrfToken();
      if (csrf) {
        headers["X-CSRF-Token"] = csrf;
      }
    }

    const response = await fetchApi(path, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });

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
      const response = await perform("/auth/web/login", { method: "POST", body: input }, false);
      if (!response.ok) {
        throw await readError(response);
      }
      const parsed = sessionResponseSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) {
        throw new ApiError(
          response.status,
          "INVALID_RESPONSE",
          "The server sent an unexpected response.",
        );
      }
      return parsed.data.user;
    },

    async logout() {
      try {
        await perform("/auth/web/logout", { method: "POST", body: {} }, false);
      } catch {
        // Signing out locally must work even when the server is unreachable.
      }
    },

    getMe: () => requestJson("/me", {}, publicUserSchema),

    updateMe: (input) => requestJson("/me", { method: "PATCH", body: input }, publicUserSchema),

    deleteMe: () => requestVoid("/me", { method: "DELETE" }),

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
