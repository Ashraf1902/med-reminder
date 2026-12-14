import { afterEach, describe, expect, it, vi } from "vitest";
import { StructuredLogger } from "./structured-logger.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function writtenLine(spy: { mock: { calls: unknown[][] } }): string {
  return String(spy.mock.calls[0]?.[0] ?? "");
}

describe("StructuredLogger", () => {
  it("writes one JSON line with the context and without the stack", () => {
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const logger = new StructuredLogger(true);

    logger.error("api_error name=Error", "Error: private note\n    at handler", "Telemetry");

    const line = writtenLine(write);
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      context: "Telemetry",
      message: "api_error name=Error",
    });
    expect(line).not.toContain("private note");
    expect(line.trimEnd().split("\n")).toHaveLength(1);
  });

  it("falls back to App when a lone stack is passed as the second argument", () => {
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const logger = new StructuredLogger(true);

    logger.error("boom", "Error: private note\n    at handler");

    const parsed = JSON.parse(writtenLine(write)) as { context: string };
    expect(parsed.context).toBe("App");
    expect(JSON.stringify(parsed)).not.toContain("private note");
  });
});
