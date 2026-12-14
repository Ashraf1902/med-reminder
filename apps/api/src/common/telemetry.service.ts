import { Inject, Injectable, Logger } from "@nestjs/common";
import { ENV, type Env } from "../config/env.js";

export interface ErrorReportContext {
  requestId?: string;
  method?: string;
  route?: string;
  statusCode: number;
}

export interface ErrorReportEvent {
  event: "api_error";
  requestId?: string;
  method?: string;
  route?: string;
  statusCode: number;
  errorName: string;
  errorCode?: string;
}

interface ExceptionLike {
  name?: unknown;
  code?: unknown;
}

function errorName(exception: unknown): string {
  if (exception instanceof Error) {
    return exception.name;
  }
  if (typeof exception === "object" && exception !== null) {
    const name = (exception as ExceptionLike).name;
    if (typeof name === "string" && /^[A-Za-z]+Error$/.test(name)) {
      return name;
    }
  }
  return "UnknownError";
}

function errorCode(exception: unknown): string | undefined {
  if (typeof exception !== "object" || exception === null) {
    return undefined;
  }
  const code = (exception as ExceptionLike).code;
  return typeof code === "string" && /^(P\d{4}|[A-Z][A-Z0-9_]{2,40})$/.test(code)
    ? code
    : undefined;
}

/**
 * Builds the only error shape allowed to leave the process: route, status,
 * names and ids. Messages, bodies, headers, query strings and stack traces are
 * deliberately absent, so a Prisma error that embeds a medicine name cannot
 * reach an error tracker.
 */
export function buildErrorReport(
  exception: unknown,
  context: ErrorReportContext,
): ErrorReportEvent {
  return {
    event: "api_error",
    requestId: context.requestId,
    method: context.method,
    route: context.route,
    statusCode: context.statusCode,
    errorName: errorName(exception),
    errorCode: errorCode(exception),
  };
}

@Injectable()
export class TelemetryService {
  private readonly logger = new Logger("Telemetry");
  private readonly url: string | undefined;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.url = env.ERROR_TRACKING_URL;
  }

  capture(exception: unknown, context: ErrorReportContext): void {
    const event = buildErrorReport(exception, context);
    this.logger.error(
      `api_error name=${event.errorName} status=${event.statusCode} route=${event.route ?? "?"} requestId=${event.requestId ?? "-"}`,
    );
    if (!this.url) {
      return;
    }

    // Fire-and-forget: telemetry must never delay or fail a response. The
    // payload is already scrubbed by buildErrorReport.
    void fetch(this.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(this.env.ERROR_TRACKING_TIMEOUT_MS),
    }).catch(() => {
      this.logger.warn("error tracking endpoint did not accept the event");
    });
  }
}
