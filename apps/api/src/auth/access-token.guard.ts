import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { TokenService } from "./token.service.js";

export interface AuthenticatedRequest {
  headers: { authorization?: string | string[] | undefined };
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
  constructor(private readonly tokens: TokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;

    if (typeof header !== "string" || !header.startsWith("Bearer ")) {
      throw unauthorizedException();
    }

    const token = header.slice("Bearer ".length).trim();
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
