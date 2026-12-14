import { randomBytes, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { API_PREFIX, type AuthTokens } from "@med/shared";
import { ENV, type Env } from "../config/env.js";
import {
  ACCESS_COOKIE,
  CSRF_COOKIE,
  REFRESH_COOKIE,
  readCookie,
  serializeCookie,
  type CookieRequestLike,
  type CookieResponseLike,
} from "../common/cookies.js";

const API_PATH = API_PREFIX;
const AUTH_PATH = `${API_PREFIX}/auth`;
const CSRF_PATH = "/";

/**
 * Owns the browser cookie contract. Access and refresh tokens are httpOnly;
 * the CSRF token is deliberately readable by the dashboard so it can echo it
 * in the `X-CSRF-Token` header (double-submit defence).
 */
@Injectable()
export class SessionCookieService {
  constructor(@Inject(ENV) private readonly env: Env) {}

  private get secure(): boolean {
    return this.env.NODE_ENV === "production";
  }

  private get refreshMaxAgeSeconds(): number {
    return this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;
  }

  setSession(response: CookieResponseLike, tokens: AuthTokens): string {
    const csrfToken = randomBytes(32).toString("base64url");
    const common = { secure: this.secure, sameSite: "Lax" as const };
    response.append(
      "Set-Cookie",
      serializeCookie(ACCESS_COOKIE, tokens.accessToken, {
        ...common,
        httpOnly: true,
        path: API_PATH,
        maxAgeSeconds: tokens.expiresIn,
      }),
    );
    response.append(
      "Set-Cookie",
      serializeCookie(REFRESH_COOKIE, tokens.refreshToken, {
        ...common,
        httpOnly: true,
        path: AUTH_PATH,
        maxAgeSeconds: this.refreshMaxAgeSeconds,
      }),
    );
    response.append(
      "Set-Cookie",
      serializeCookie(CSRF_COOKIE, csrfToken, {
        ...common,
        httpOnly: false,
        path: CSRF_PATH,
        maxAgeSeconds: this.refreshMaxAgeSeconds,
      }),
    );
    return csrfToken;
  }

  clearSession(response: CookieResponseLike): void {
    const common = { secure: this.secure, sameSite: "Lax" as const, maxAgeSeconds: 0 };
    response.append(
      "Set-Cookie",
      serializeCookie(ACCESS_COOKIE, "", { ...common, httpOnly: true, path: API_PATH }),
    );
    response.append(
      "Set-Cookie",
      serializeCookie(REFRESH_COOKIE, "", { ...common, httpOnly: true, path: AUTH_PATH }),
    );
    response.append(
      "Set-Cookie",
      serializeCookie(CSRF_COOKIE, "", { ...common, httpOnly: false, path: CSRF_PATH }),
    );
  }

  accessToken(request: CookieRequestLike): string | undefined {
    return readCookie(request, ACCESS_COOKIE);
  }

  refreshToken(request: CookieRequestLike): string | undefined {
    return readCookie(request, REFRESH_COOKIE);
  }

  csrfToken(request: CookieRequestLike): string | undefined {
    return readCookie(request, CSRF_COOKIE);
  }

  hasSessionCookies(request: CookieRequestLike): boolean {
    return Boolean(this.accessToken(request) ?? this.refreshToken(request));
  }
}

/** Constant-time comparison that never throws on length mismatch. */
export function secretsMatch(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
