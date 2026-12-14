import { describe, expect, it, vi } from "vitest";
import type { AuthTokens } from "@med/shared";
import { ApiError, SessionExpiredError, createApiClient } from "./api-client";

const tokens: AuthTokens = {
  accessToken: "access-1",
  refreshToken: "refresh-1",
  tokenType: "Bearer",
  expiresIn: 900,
};

const nextTokens: AuthTokens = {
  accessToken: "access-2",
  refreshToken: "refresh-2",
  tokenType: "Bearer",
  expiresIn: 900,
};

const user = {
  id: "user-1",
  email: "amina@example.com",
  name: "Amina",
  timezone: "Africa/Cairo",
  createdAt: "2026-12-01T09:00:00.000Z",
};

const authBody = { user, tokens };

const medicine = {
  id: "med-1",
  name: "Amoxicillin",
  strength: "500 mg",
  form: "capsule",
  notes: null,
  active: true,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  schedule: null,
};

const medicinePage = { items: [medicine], total: 1, limit: 50, offset: 0 };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setup(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init });
    return handler(url, init);
  });
  let stored: AuthTokens | null = null;
  const client = createApiClient({
    baseUrl: "http://api.test/api/v1/",
    fetchImpl: fetchImpl as unknown as typeof fetch,
    getTokens: () => stored,
    onTokens: (value) => {
      stored = value;
    },
    timeoutMs: 1_000,
  });
  return {
    client,
    calls,
    stored: () => stored,
    setStored: (value: AuthTokens | null) => (stored = value),
  };
}

function headerOf(init: RequestInit | undefined, name: string): string | undefined {
  const headers = (init?.headers ?? {}) as Record<string, string>;
  return headers[name];
}

describe("authentication", () => {
  it("sends credentials without an auth header and stores the tokens", async () => {
    const { client, calls, stored } = setup(() => json(authBody));

    const result = await client.signIn("amina@example.com", "correct horse battery");
    expect(result.user.email).toBe("amina@example.com");
    expect(stored()?.accessToken).toBe("access-1");
    expect(calls[0]?.url).toBe("http://api.test/api/v1/auth/login");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(headerOf(calls[0]?.init, "Authorization")).toBeUndefined();
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      email: "amina@example.com",
      password: "correct horse battery",
    });
  });

  it("keeps the error code from the API", async () => {
    const { client } = setup(() =>
      json({ code: "INVALID_CREDENTIALS", message: "Email or password is wrong" }, 401),
    );

    await expect(client.signIn("amina@example.com", "wrong")).rejects.toMatchObject({
      status: 401,
      code: "INVALID_CREDENTIALS",
    });
  });

  it("clears the local session on sign out even when the request fails", async () => {
    const { client, setStored, stored } = setup(() => {
      throw new TypeError("offline");
    });
    setStored(tokens);

    await client.signOut();
    expect(stored()).toBeNull();
  });

  it("maps a network failure and an abort to readable codes", async () => {
    const offline = setup(() => {
      throw new TypeError("offline");
    });
    await expect(offline.client.me()).rejects.toMatchObject({ status: 0, code: "NETWORK" });

    const aborted = setup(() => {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    });
    await expect(aborted.client.me()).rejects.toMatchObject({ status: 0, code: "TIMEOUT" });
  });
});

describe("token refresh", () => {
  it("refreshes once for concurrent 401s and retries with the new token", async () => {
    let refreshCount = 0;
    let medicineCalls = 0;
    const state = setup((url, init) => {
      if (url.endsWith("/auth/refresh")) {
        refreshCount += 1;
        return json({ user, tokens: nextTokens });
      }
      if (url.endsWith("/medicines")) {
        medicineCalls += 1;
        if (headerOf(init, "Authorization") === "Bearer access-2") {
          return json(medicinePage);
        }
        return json({ code: "UNAUTHORIZED", message: "Expired" }, 401);
      }
      return json({ code: "NOT_FOUND", message: "No route" }, 404);
    });
    state.setStored(tokens);

    const [first, second] = await Promise.all([
      state.client.listMedicines(),
      state.client.listMedicines(),
    ]);

    expect(first.items).toHaveLength(1);
    expect(second.items).toHaveLength(1);
    expect(refreshCount).toBe(1);
    expect(medicineCalls).toBe(4);
    expect(state.stored()?.refreshToken).toBe("refresh-2");
  });

  it("ends the session when refresh is rejected", async () => {
    const state = setup((url) =>
      url.endsWith("/auth/refresh")
        ? json({ code: "UNAUTHORIZED", message: "Replayed" }, 401)
        : json({ code: "UNAUTHORIZED", message: "Expired" }, 401),
    );
    state.setStored(tokens);

    await expect(state.client.listMedicines()).rejects.toBeInstanceOf(SessionExpiredError);
    expect(state.stored()).toBeNull();
  });

  it("does not try to refresh a login failure", async () => {
    const state = setup(() => json({ code: "INVALID_CREDENTIALS", message: "Wrong" }, 401));
    state.setStored(tokens);

    await expect(state.client.signIn("amina@example.com", "wrong")).rejects.toBeInstanceOf(
      ApiError,
    );
  });
});

describe("responses", () => {
  it("rejects a payload that does not match the shared schema", async () => {
    const { client, setStored } = setup(() => json({ items: [{ id: "only" }], total: 1 }));
    setStored(tokens);

    await expect(client.listMedicines()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("returns undefined for 204 responses", async () => {
    const { client, setStored } = setup(() => new Response(null, { status: 204 }));
    setStored(tokens);

    await expect(client.deleteMedicine("med-1")).resolves.toBeUndefined();
  });

  it("validates and returns a medicine", async () => {
    const { client, setStored } = setup(() => json(medicine));
    setStored(tokens);

    await expect(client.getMedicine("med-1")).resolves.toMatchObject({
      name: "Amoxicillin",
      schedule: null,
    });
  });
});

describe("doses", () => {
  it("posts take and undo by encoded id with an empty JSON body", async () => {
    const dose = {
      id: "dose 1",
      medicineId: "med-1",
      medicineName: "Amoxicillin",
      scheduleId: "sch-1",
      scheduledAt: "2026-12-13T06:00:00.000Z",
      status: "PENDING",
      takenAt: null,
      doseText: "1 capsule",
    };
    const { client, calls, setStored } = setup((url) =>
      json({
        ...dose,
        status: url.endsWith("/undo") ? "PENDING" : "TAKEN",
        takenAt: url.endsWith("/undo") ? null : "2026-12-13T07:00:00.000Z",
      }),
    );
    setStored(tokens);

    await expect(client.takeDose("dose 1")).resolves.toMatchObject({ status: "TAKEN" });
    await expect(client.undoDose("dose 1")).resolves.toMatchObject({ status: "PENDING" });

    expect(calls[0]?.url).toBe("http://api.test/api/v1/doses/dose%201/take");
    expect(calls[1]?.url).toBe("http://api.test/api/v1/doses/dose%201/undo");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({});
    expect(calls[0]?.init?.method).toBe("POST");
  });

  it("sends the original takenAt and asks the list for one status", async () => {
    const dose = {
      id: "dose-1",
      medicineId: "med-1",
      medicineName: "Amoxicillin",
      scheduleId: "sch-1",
      scheduledAt: "2026-12-13T06:00:00.000Z",
      status: "TAKEN",
      takenAt: "2026-12-13T07:00:00.000Z",
      doseText: "1 capsule",
    };
    const { client, calls, setStored } = setup((url) =>
      url.includes("/doses?")
        ? json({ items: [dose], total: 1, limit: 200, offset: 0 })
        : json(dose),
    );
    setStored(tokens);

    const page = await client.listDoses(
      new Date("2026-12-13T00:00:00.000Z"),
      new Date("2026-12-14T00:00:00.000Z"),
      "TAKEN",
    );
    expect(page.items).toHaveLength(1);
    expect(calls[0]?.url).toContain("status=TAKEN");
    expect(calls[0]?.url).toContain("limit=200");

    await client.takeDose("dose-1", "2026-12-13T07:00:00.000Z");
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      takenAt: "2026-12-13T07:00:00.000Z",
    });
  });
});

describe("uploads", () => {
  it("posts multipart form data with the auth header", async () => {
    const scan = {
      id: "scan-1",
      status: "READY",
      rawText: "AMOXICILLIN",
      candidates: [],
      confirmedCandidates: [],
      createdAt: "2026-12-13T08:00:00.000Z",
      expiresAt: "2026-12-14T08:00:00.000Z",
      hasImage: true,
    };
    const { client, calls, setStored } = setup(() => json(scan, 201));
    setStored(tokens);

    const result = await client.createScan({
      uri: "file:///tmp/box.jpg",
      name: "box.jpg",
      type: "image/jpeg",
      file: new Blob(["jpeg-bytes"], { type: "image/jpeg" }),
    });

    expect(result.status).toBe("READY");
    expect(calls[0]?.url).toBe("http://api.test/api/v1/scans");
    expect(calls[0]?.init?.body).toBeInstanceOf(FormData);
    expect((calls[0]?.init?.body as FormData).get("file")).not.toBeNull();
    expect(headerOf(calls[0]?.init, "Authorization")).toBe("Bearer access-1");
    expect(headerOf(calls[0]?.init, "Content-Type")).toBeUndefined();
  });

  it("builds an authenticated image target", () => {
    const { client, setStored } = setup(() => json(medicine));
    setStored(tokens);

    const target = client.scanImageTarget("scan 1");
    expect(target.url).toBe("http://api.test/api/v1/scans/scan%201/image");
    expect(target.headers.Authorization).toBe("Bearer access-1");
  });
});
