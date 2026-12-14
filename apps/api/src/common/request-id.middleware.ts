import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { NextFunction, Response } from "express";

export interface RequestWithContext {
  method?: string;
  url?: string;
  headers: { "x-request-id"?: string | string[] };
  requestId?: string;
}

const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;
const logger = new Logger("HTTP");

function incomingId(value: string | string[] | undefined): string | undefined {
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate && VALID_REQUEST_ID.test(candidate) ? candidate : undefined;
}

export interface RequestIdOptions {
  /** Tests keep the header and error id without noisy request logs. */
  logRequests: boolean;
}

/**
 * Gives every request a correlation id, echoes it in `X-Request-Id` and logs a
 * single completion line with method, path, status and duration. Bodies,
 * query strings and user data are never logged.
 */
export function requestIdMiddleware(options: RequestIdOptions) {
  return (request: RequestWithContext, response: Response, next: NextFunction): void => {
    const requestId = incomingId(request.headers["x-request-id"]) ?? randomUUID();
    request.requestId = requestId;
    response.setHeader("X-Request-Id", requestId);

    if (options.logRequests) {
      const started = performance.now();
      response.on("finish", () => {
        const path = (request.url ?? "/").split("?")[0] ?? "/";
        const duration = Math.round(performance.now() - started);
        logger.log(
          `${request.method ?? "?"} ${path} ${response.statusCode} ${duration}ms requestId=${requestId}`,
        );
      });
    }

    next();
  };
}
