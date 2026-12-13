import { createHash, randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { SignJWT, jwtVerify } from "jose";
import { accessTokenPayloadSchema, type AccessTokenPayload } from "@med/shared";
import { ENV, type Env } from "../config/env.js";

export class InvalidAccessTokenError extends Error {
  constructor() {
    super("Invalid access token");
    this.name = "InvalidAccessTokenError";
  }
}

export interface IssuedRefreshToken {
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

const ISSUER = "med-reminder-api";
const AUDIENCE = "med-reminder";

@Injectable()
export class TokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.key = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  }

  get accessTokenTtlSeconds(): number {
    return this.env.ACCESS_TOKEN_TTL_SECONDS;
  }

  async signAccessToken(userId: string): Promise<string> {
    return new SignJWT({ typ: "access" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.env.ACCESS_TOKEN_TTL_SECONDS}s`)
      .sign(this.key);
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ["HS256"],
        issuer: ISSUER,
        audience: AUDIENCE,
      });

      const parsed = accessTokenPayloadSchema.safeParse({ sub: payload.sub, typ: payload.typ });
      if (!parsed.success) {
        throw new InvalidAccessTokenError();
      }
      return parsed.data;
    } catch {
      throw new InvalidAccessTokenError();
    }
  }

  /** Opaque refresh token: only its SHA-256 hash is stored. */
  createRefreshToken(): IssuedRefreshToken {
    const token = randomBytes(32).toString("base64url");
    return {
      token,
      tokenHash: hashRefreshToken(token),
      expiresAt: new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    };
  }
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
