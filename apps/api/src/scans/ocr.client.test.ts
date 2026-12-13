import { afterEach, describe, expect, it, vi } from "vitest";
import { loadEnv } from "../config/env.js";
import { OcrClient, OcrClientError } from "./ocr.client.js";

const env = loadEnv({
  ...process.env,
  OCR_SERVICE_URL: "http://ocr.test",
  OCR_SERVICE_TIMEOUT_MS: "250",
});

const payload = {
  rawText: "Amoxicillin",
  width: 10,
  height: 10,
  lines: [],
  candidates: [],
};

function client(): OcrClient {
  return new OcrClient(env);
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(OcrClientError);
    return (error as OcrClientError).code;
  }
  throw new Error("expected an OcrClientError");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OcrClient", () => {
  it("posts the JPEG as multipart form data", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(init?.body).toBeInstanceOf(FormData);
      const file = (init?.body as FormData).get("file");
      expect(file).toBeInstanceOf(Blob);
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(client().recognize(Buffer.from("jpeg"))).resolves.toMatchObject({
      rawText: "Amoxicillin",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://ocr.test/ocr",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("maps HTTP failures to OCR_UNAVAILABLE", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );

    await expect(codeOf(client().recognize(Buffer.from("x")))).resolves.toBe("OCR_UNAVAILABLE");
  });

  it("maps network failures to OCR_UNAVAILABLE", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    await expect(codeOf(client().recognize(Buffer.from("x")))).resolves.toBe("OCR_UNAVAILABLE");
  });

  it("maps a timeout to OCR_TIMEOUT", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const error = new Error("timed out");
        error.name = "TimeoutError";
        throw error;
      }),
    );

    await expect(codeOf(client().recognize(Buffer.from("x")))).resolves.toBe("OCR_TIMEOUT");
  });

  it("rejects a payload that does not match the contract", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ rawText: "missing fields" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    await expect(codeOf(client().recognize(Buffer.from("x")))).resolves.toBe(
      "OCR_INVALID_RESPONSE",
    );
  });
});
