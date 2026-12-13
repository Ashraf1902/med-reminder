import { Inject, Injectable } from "@nestjs/common";
import { ocrResultSchema, type OcrResult } from "@med/shared";
import { ENV, type Env } from "../config/env.js";

export type OcrErrorCode = "OCR_UNAVAILABLE" | "OCR_TIMEOUT" | "OCR_INVALID_RESPONSE";

export class OcrClientError extends Error {
  constructor(readonly code: OcrErrorCode) {
    super(code);
    this.name = "OcrClientError";
  }
}

/** Thin client for the private FastAPI OCR service. */
@Injectable()
export class OcrClient {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async recognize(image: Buffer): Promise<OcrResult> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), "scan.jpg");

    let response: Response;
    try {
      response = await fetch(`${this.env.OCR_SERVICE_URL.replace(/\/+$/, "")}/ocr`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(this.env.OCR_SERVICE_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new OcrClientError(timedOut ? "OCR_TIMEOUT" : "OCR_UNAVAILABLE");
    }

    if (!response.ok) {
      throw new OcrClientError("OCR_UNAVAILABLE");
    }

    const payload: unknown = await response.json().catch(() => null);
    const parsed = ocrResultSchema.safeParse(payload);
    if (!parsed.success) {
      throw new OcrClientError("OCR_INVALID_RESPONSE");
    }
    return parsed.data;
  }
}
