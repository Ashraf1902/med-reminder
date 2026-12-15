/**
 * Typed API client. Framework free on purpose: React Native screens wrap it,
 * and Vitest tests it with a fake fetch. Every response is validated with the
 * shared Zod schemas, so a contract drift fails loudly instead of rendering
 * half a medicine.
 */
import {
  authResponseSchema,
  errorResponseSchema,
  doseSchema,
  medicineSchema,
  paginatedDosesSchema,
  paginatedMedicinesSchema,
  publicUserSchema,
  scanSchema,
  type AuthResponse,
  type AuthTokens,
  type ConfirmScanInput,
  type CreateMedicineInput,
  type Dose,
  type Medicine,
  type PaginatedDoses,
  type PaginatedMedicines,
  type PublicUser,
  type RegisterInput,
  type Scan,
  type ScheduleInput,
  type UpdateMedicineInput,
  type UpdateMeInput,
} from "@med/shared";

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

/** The refresh token was rejected or the session was revoked: sign in again. */
export class SessionExpiredError extends Error {
  constructor() {
    super("Your session ended. Sign in again.");
    this.name = "SessionExpiredError";
  }
}

interface Schema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { message: string } };
}

export interface ScanPhoto {
  uri: string;
  name: string;
  type: string;
  /** Web image pickers give a real File; native gives a file:// uri. */
  file?: Blob;
}

export interface UploadTarget {
  url: string;
  headers: Record<string, string>;
}

export interface ApiClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  getTokens?: () => AuthTokens | null;
  onTokens?: (tokens: AuthTokens | null) => void | Promise<void>;
  timeoutMs?: number;
}

export interface ApiClient {
  signIn(email: string, password: string): Promise<AuthResponse>;
  signUp(input: RegisterInput): Promise<AuthResponse>;
  signOut(): Promise<void>;
  me(): Promise<PublicUser>;
  updateMe(input: UpdateMeInput): Promise<PublicUser>;
  listMedicines(): Promise<PaginatedMedicines>;
  getMedicine(id: string): Promise<Medicine>;
  createMedicine(input: CreateMedicineInput): Promise<Medicine>;
  updateMedicine(id: string, input: UpdateMedicineInput): Promise<Medicine>;
  deleteMedicine(id: string): Promise<void>;
  setSchedule(id: string, input: ScheduleInput): Promise<Medicine>;
  listDoses(from: Date, to: Date, status?: Dose["status"]): Promise<PaginatedDoses>;
  takeDose(id: string, takenAt?: string): Promise<Dose>;
  undoDose(id: string): Promise<Dose>;
  createScan(photo: ScanPhoto): Promise<Scan>;
  getScan(id: string): Promise<Scan>;
  confirmScan(id: string, input: ConfirmScanInput): Promise<Medicine>;
  scanImageTarget(id: string): UploadTarget;
}

interface RequestOptions<T> {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  form?: FormData;
  auth?: boolean;
  schema?: Schema<T>;
}

const DEFAULT_TIMEOUT_MS = 20_000;

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function isAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error
    ? (error as { name?: unknown }).name === "AbortError"
    : false;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const baseUrl = trimSlash(options.baseUrl);
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const getTokens = options.getTokens ?? (() => null);
  const onTokens = options.onTokens ?? (() => undefined);

  let refreshing: Promise<AuthTokens | null> | null = null;

  async function send(
    path: string,
    request: RequestOptions<unknown>,
    token?: string,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (baseUrl.includes("ngrok")) {
      headers["ngrok-skip-browser-warning"] = "true";
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (request.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    try {
      return await doFetch(`${baseUrl}${path}`, {
        method: request.method ?? "GET",
        headers,
        body:
          request.form ?? (request.body === undefined ? undefined : JSON.stringify(request.body)),
        signal: controller.signal,
      });
    } catch (error) {
      if (isAbort(error)) {
        throw new ApiError(0, "TIMEOUT", "The server took too long to answer. Try again.");
      }
      throw new ApiError(0, "NETWORK", "Can't reach the server. Check your connection.");
    } finally {
      clearTimeout(timer);
    }
  }

  async function readError(response: Response): Promise<ApiError> {
    const payload: unknown = await response.json().catch(() => null);
    const parsed = errorResponseSchema.safeParse(payload);
    if (parsed.success) {
      return new ApiError(
        response.status,
        parsed.data.code,
        parsed.data.message,
        parsed.data.details,
      );
    }
    return new ApiError(response.status, "HTTP_ERROR", `Request failed (${response.status}).`);
  }

  async function refreshTokens(): Promise<AuthTokens | null> {
    if (refreshing) {
      return refreshing;
    }
    refreshing = (async () => {
      const current = getTokens();
      if (!current) {
        return null;
      }
      try {
        const response = await send("/auth/refresh", {
          method: "POST",
          body: { refreshToken: current.refreshToken },
        });
        if (!response.ok) {
          return null;
        }
        const payload: unknown = await response.json().catch(() => null);
        const parsed = authResponseSchema.safeParse(payload);
        if (!parsed.success) {
          return null;
        }
        await onTokens(parsed.data.tokens);
        return parsed.data.tokens;
      } catch {
        return null;
      } finally {
        refreshing = null;
      }
    })();

    return refreshing;
  }

  async function request<T>(path: string, requestOptions: RequestOptions<T> = {}): Promise<T> {
    const useAuth = requestOptions.auth !== false;
    let response = await send(path, requestOptions, useAuth ? getTokens()?.accessToken : undefined);

    if (response.status === 401 && useAuth && getTokens()) {
      const refreshed = await refreshTokens();
      if (!refreshed) {
        await onTokens(null);
        throw new SessionExpiredError();
      }
      response = await send(path, requestOptions, getTokens()?.accessToken);
      if (response.status === 401) {
        await onTokens(null);
        throw new SessionExpiredError();
      }
    }

    if (!response.ok) {
      throw await readError(response);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const payload: unknown = await response.json().catch(() => null);
    if (!requestOptions.schema) {
      return payload as T;
    }
    const parsed = requestOptions.schema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError(0, "INVALID_RESPONSE", "The server sent an unexpected response.");
    }
    return parsed.data;
  }

  async function signIn(email: string, password: string): Promise<AuthResponse> {
    const result = await request("/auth/login", {
      method: "POST",
      auth: false,
      body: { email, password },
      schema: authResponseSchema,
    });
    await onTokens(result.tokens);
    return result;
  }

  async function signUp(input: RegisterInput): Promise<AuthResponse> {
    const result = await request("/auth/register", {
      method: "POST",
      auth: false,
      body: input,
      schema: authResponseSchema,
    });
    await onTokens(result.tokens);
    return result;
  }

  async function signOut(): Promise<void> {
    const current = getTokens();
    try {
      if (current) {
        await request("/auth/logout", {
          method: "POST",
          body: { refreshToken: current.refreshToken },
        });
      }
    } catch {
      // Revoking is best effort; the local session is cleared regardless.
    } finally {
      await onTokens(null);
    }
  }

  async function createScan(photo: ScanPhoto): Promise<Scan> {
    const form = new FormData();
    // React Native accepts { uri, name, type } where the browser expects a Blob.
    const file =
      photo.file ?? ({ uri: photo.uri, name: photo.name, type: photo.type } as unknown as Blob);
    form.append("file", file, photo.name);
    return request("/scans", { method: "POST", form, schema: scanSchema });
  }

  return {
    signIn,
    signUp,
    signOut,
    me: () => request("/me", { schema: publicUserSchema }),
    updateMe: (input) => request("/me", { method: "PATCH", body: input, schema: publicUserSchema }),
    listMedicines: () => request("/medicines", { schema: paginatedMedicinesSchema }),
    getMedicine: (id) =>
      request(`/medicines/${encodeURIComponent(id)}`, { schema: medicineSchema }),
    createMedicine: (input) =>
      request("/medicines", { method: "POST", body: input, schema: medicineSchema }),
    updateMedicine: (id, input) =>
      request(`/medicines/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: input,
        schema: medicineSchema,
      }),
    deleteMedicine: (id) => request(`/medicines/${encodeURIComponent(id)}`, { method: "DELETE" }),
    setSchedule: (id, input) =>
      request(`/medicines/${encodeURIComponent(id)}/schedule`, {
        method: "PUT",
        body: input,
        schema: medicineSchema,
      }),
    listDoses: (from, to, status) =>
      request(
        `/doses?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(
          to.toISOString(),
        )}&limit=200${status ? `&status=${status}` : ""}`,
        { schema: paginatedDosesSchema },
      ),
    takeDose: (id, takenAt) =>
      request(`/doses/${encodeURIComponent(id)}/take`, {
        method: "POST",
        body: takenAt ? { takenAt } : {},
        schema: doseSchema,
      }),
    undoDose: (id) =>
      request(`/doses/${encodeURIComponent(id)}/undo`, {
        method: "POST",
        body: {},
        schema: doseSchema,
      }),
    createScan,
    getScan: (id) => request(`/scans/${encodeURIComponent(id)}`, { schema: scanSchema }),
    confirmScan: (id, input) =>
      request(`/scans/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
        body: input,
        schema: medicineSchema,
      }),
    scanImageTarget: (id) => {
      const token = getTokens()?.accessToken;
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      return {
        url: `${baseUrl}/scans/${encodeURIComponent(id)}/image`,
        headers,
      };
    },
  };
}
