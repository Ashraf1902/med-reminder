import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { loginSchema, type LoginInput, type SessionResponse } from "@med/shared";
import type { Request, Response } from "express";
import { ENV, type Env } from "../config/env.js";
import { AUTH_THROTTLE } from "../config/rate-limit.js";
import { assertAllowedOrigin, SkipCsrf } from "../common/csrf.guard.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { AuthService } from "./auth.service.js";
import { SessionCookieService } from "./session-cookie.service.js";

function sessionExpired(): UnauthorizedException {
  return new UnauthorizedException({
    code: "SESSION_EXPIRED",
    message: "Sign in again",
  });
}

/**
 * Browser session endpoints. They wrap the same auth service as the mobile
 * API, but keep tokens in httpOnly cookies and return only the profile.
 * CSRF is enforced globally for every unsafe cookie-authenticated request.
 */
@Controller("auth/web")
export class WebAuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: SessionCookieService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post("login")
  @HttpCode(200)
  @Throttle(AUTH_THROTTLE)
  @SkipCsrf()
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    // A browser form cannot set this JSON content type or read the response,
    // but requiring a configured Origin also blocks login CSRF.
    assertAllowedOrigin(request, this.env.WEB_ORIGIN);
    const result = await this.auth.login(body);
    this.cookies.setSession(response, result.tokens);
    return { user: result.user };
  }

  @Post("refresh")
  @HttpCode(200)
  @Throttle(AUTH_THROTTLE)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    const token = this.cookies.refreshToken(request);
    if (!token) {
      throw sessionExpired();
    }
    try {
      const result = await this.auth.refresh(token);
      this.cookies.setSession(response, result.tokens);
      return { user: result.user };
    } catch (error) {
      this.cookies.clearSession(response);
      throw error;
    }
  }

  @Post("logout")
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const token = this.cookies.refreshToken(request);
    if (token) {
      await this.auth.logout(token);
    }
    this.cookies.clearSession(response);
  }
}
