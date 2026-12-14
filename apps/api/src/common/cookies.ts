/**
 * Minimal cookie parsing/serialisation. The API only sets three first-party
 * cookies, so a dependency is not justified; values are base64url or opaque
 * tokens and are URL-encoded defensively.
 */

export const ACCESS_COOKIE = "med_access";
export const REFRESH_COOKIE = "med_refresh";
export const CSRF_COOKIE = "med_csrf";
export const CSRF_HEADER = "x-csrf-token";

export interface CookieRequestLike {
  headers: {
    cookie?: string | string[] | undefined;
    origin?: string | string[] | undefined;
  };
}

export interface CookieResponseLike {
  append(name: string, value: string): void;
}

export function parseCookieHeader(header: string | string[] | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  const value = Array.isArray(header) ? header.join("; ") : header;
  if (!value) {
    return cookies;
  }
  for (const part of value.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 1) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    const raw = part.slice(separator + 1).trim();
    if (!name || cookies.has(name)) {
      continue;
    }
    try {
      cookies.set(name, decodeURIComponent(raw));
    } catch {
      cookies.set(name, raw);
    }
  }
  return cookies;
}

export function readCookie(request: CookieRequestLike, name: string): string | undefined {
  return parseCookieHeader(request.headers.cookie).get(name);
}

export interface CookieOptions {
  maxAgeSeconds: number;
  path: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Lax" | "Strict";
}

export function serializeCookie(name: string, value: string, options: CookieOptions): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSeconds))}`,
    `SameSite=${options.sameSite}`,
  ];
  if (options.httpOnly) {
    parts.push("HttpOnly");
  }
  if (options.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
