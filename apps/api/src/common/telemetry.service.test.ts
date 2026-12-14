import { describe, expect, it, vi } from "vitest";
import { loadEnv } from "../config/env.js";
import { buildErrorReport, TelemetryService } from "./telemetry.service.js";

describe("buildErrorReport", () => {
  it("keeps only the route, status, error name and code", () => {
    const error = Object.assign(new Error("Medicine X for patient@example.com failed"), {
      code: "P2025",
    });

    const report = buildErrorReport(error, {
      requestId: "req-1234",
      method: "POST",
      route: "/api/v1/medicines",
      statusCode: 500,
    });

    expect(report).toEqual({
      event: "api_error",
      requestId: "req-1234",
      method: "POST",
      route: "/api/v1/medicines",
      statusCode: 500,
      errorName: "Error",
      errorCode: "P2025",
    });
    expect(JSON.stringify(report)).not.toContain("Medicine X");
    expect(JSON.stringify(report)).not.toContain("patient@example.com");
  });

  it("does not copy arbitrary codes or messages", () => {
    const error = Object.assign(new Error("secret"), { code: "contains personal data!" });
    const report = buildErrorReport(error, { statusCode: 500 });

    expect(report.errorCode).toBeUndefined();
    expect(report.errorName).toBe("Error");
    expect(JSON.stringify(report)).not.toContain("secret");
  });
});

describe("TelemetryService", () => {
  it("posts the scrubbed event and never the exception message", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const env = loadEnv({ ERROR_TRACKING_URL: "https://tracker.example/events" });
    const telemetry = new TelemetryService(env);
    telemetry.capture(new Error("private note"), {
      requestId: "req-5678",
      method: "GET",
      route: "/api/v1/doses",
      statusCode: 500,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      event: "api_error",
      requestId: "req-5678",
      route: "/api/v1/doses",
      statusCode: 500,
    });
    expect(String(init.body)).not.toContain("private note");

    vi.unstubAllGlobals();
  });
});
