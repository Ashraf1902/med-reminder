import {
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ENV, type Env } from "../config/env.js";
import { CSRF_HEADER, type CookieRequestLike } from "./cookies.js";
import { SessionCookieService, secretsMatch } from "../auth/session-cookie.service.js";

const SKIP_CSRF = "skipCsrf";

/** Login establishes a new session, so it has no CSRF token to double-submit. */
export const SkipCsrf = (): MethodDecorator & ClassDecorator => SetMetadata(SKIP_CSRF, true);

export interface CsrfRequest extends CookieRequestLike {
  method?: string;
  headers: CookieRequestLike["headers"] & { [CSRF_HEADER]?: string | string[] };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function assertAllowedOrigin(request: CookieRequestLike, origins: string[]): void {
  const origin = first(request.headers.origin);
  if (!origin || !origins.includes(origin)) {
    throw new ForbiddenException({
      code: "ORIGIN_NOT_ALLOWED",
      message: "This origin is not allowed to use browser sessions",
    });
  }
}

/**
 * Double-submit CSRF check for cookie-authenticated unsafe requests. Bearer
 * clients (the phone app) carry no session cookies and are unaffected.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cookies: SessionCookieService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) {
      return true;
    }

    const request = context.switchToHttp().getRequest<CsrfRequest>();
    const method = (request.method ?? "GET").toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return true;
    }
    if (!this.cookies.hasSessionCookies(request)) {
      return true;
    }

    // A cookie-authenticated mutation must also come from a configured origin.
    assertAllowedOrigin(request, this.env.WEB_ORIGIN);

    const cookieToken = this.cookies.csrfToken(request);
    const headerToken = first(request.headers[CSRF_HEADER]);
    if (!cookieToken || !headerToken || !secretsMatch(cookieToken, headerToken)) {
      throw new ForbiddenException({
        code: "CSRF_FAILED",
        message: "Refresh the page and try again",
      });
    }
    return true;
  }
}
