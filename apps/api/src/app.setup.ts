import type { INestApplication } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { API_PREFIX } from "@med/shared";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { requestIdMiddleware } from "./common/request-id.middleware.js";
import { StructuredLogger } from "./common/structured-logger.js";
import { TelemetryService } from "./common/telemetry.service.js";
import { CORS_METHODS } from "./config/cors.js";
import { ENV, type Env } from "./config/env.js";

export interface ConfigureAppOptions {
  /** Request completion logs are off in tests. */
  logRequests: boolean;
}

/**
 * Shared HTTP setup for `main.ts` and the e2e suite, so tests exercise the same
 * CORS, headers, request ids, cookie guards and error filter as production.
 */
export function configureApp(app: INestApplication, options: ConfigureAppOptions): void {
  const env = app.get<Env>(ENV);

  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ""));

  if (options.logRequests) {
    app.useLogger(new StructuredLogger(env.NODE_ENV === "production"));
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      // HTTPS-only in production; leaving it on for localhost would cache a
      // redirect that breaks the plain-HTTP dev servers.
      strictTransportSecurity:
        env.NODE_ENV === "production" ? { maxAge: 15_552_000, includeSubDomains: true } : false,
      crossOriginResourcePolicy: { policy: "same-site" },
    }),
  );

  const express = app.getHttpAdapter().getInstance() as {
    set(name: string, value: unknown): void;
  };
  // Rate limiting and request logs need the real client address behind a
  // reverse proxy. Only enable this when every proxy in front is trusted.
  express.set("trust proxy", env.TRUST_PROXY ? 1 : false);

  app.use(requestIdMiddleware({ logRequests: options.logRequests }));

  // Authenticated JSON, scans and health must not land in a shared HTTP cache
  // or survive the back button after sign-out.
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  app.enableCors({
    origin: env.WEB_ORIGIN,
    methods: [...CORS_METHODS],
    allowedHeaders: ["Authorization", "Content-Type", "X-CSRF-Token", "X-Request-Id"],
    exposedHeaders: ["X-Request-Id"],
    credentials: true,
    maxAge: 600,
  });

  app.useGlobalFilters(new ApiExceptionFilter(app.get(TelemetryService)));

  if (env.NODE_ENV !== "test") {
    app.enableShutdownHooks();
  }
}
