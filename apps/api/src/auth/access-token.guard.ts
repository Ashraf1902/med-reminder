import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { TokenService } from "./token.service.js";
import { SessionCookieService } from "./session-cookie.service.js";

export interface AuthenticatedRequest {
  headers: {
    authorization?: string | string[] | undefined;
    cookie?: string | string[] | undefined;
  };
  userId?: string;
}

export function unauthorizedException(): UnauthorizedException {
  return new UnauthorizedException({
    code: "UNAUTHORIZED",
    message: "Sign in to continue",
  });
}

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly cookies: SessionCookieService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;

    // Native clients send a bearer token; the dashboard relies on the
    // httpOnly access cookie. Bearer wins when both are present.
    let token: string | undefined;
    if (typeof header === "string" && header.startsWith("Bearer ")) {
      token = header.slice("Bearer ".length).trim();
    } else {
      token = this.cookies.accessToken(request);
    }

    if (!token) {
      throw unauthorizedException();
    }

    try {
      const payload = await this.tokens.verifyAccessToken(token);
      request.userId = payload.sub;
      return true;
    } catch {
      throw unauthorizedException();
    }
  }
}
