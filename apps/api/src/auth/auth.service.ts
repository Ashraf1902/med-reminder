import { ConflictException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { AuthResponse, LoginInput, RegisterInput } from "@med/shared";
import { ENV, type Env } from "../config/env.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { toPublicUser } from "../users/user.mapper.js";
import { PasswordService } from "./password.service.js";
import { hashRefreshToken, TokenService } from "./token.service.js";
import type { User } from "../generated/prisma/client.js";

function unauthorized(): UnauthorizedException {
  return new UnauthorizedException({
    code: "INVALID_CREDENTIALS",
    message: "Invalid email or password",
  });
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async register(input: RegisterInput): Promise<AuthResponse> {
    const existing = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ConflictException({
        code: "EMAIL_TAKEN",
        message: "An account with this email already exists",
      });
    }

    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        name: input.name,
        timezone: input.timezone,
      },
    });

    return this.issueTokens(user);
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });

    // Same cost for unknown emails and wrong passwords.
    const matches = user
      ? await this.passwords.verify(user.passwordHash, input.password)
      : await this.passwords.verifyDummy(input.password);

    if (!user || !matches) {
      throw unauthorized();
    }

    return this.issueTokens(user);
  }

  async refresh(rawToken: string): Promise<AuthResponse> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawToken) },
      include: { user: true },
    });

    if (!stored) {
      throw unauthorized();
    }

    if (stored.revokedAt) {
      // A rotated token was presented again: assume theft and drop every session.
      await this.revokeAllForUser(stored.userId);
      throw unauthorized();
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      throw unauthorized();
    }

    const next = this.tokens.createRefreshToken();
    await this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: stored.userId,
          tokenHash: next.tokenHash,
          expiresAt: next.expiresAt,
        },
      });
      await tx.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
    });

    return {
      user: toPublicUser(stored.user),
      tokens: {
        accessToken: await this.tokens.signAccessToken(stored.userId),
        refreshToken: next.token,
        tokenType: "Bearer",
        expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS,
      },
    };
  }

  /** Idempotent: an unknown or already revoked token is not an error. */
  async logout(rawToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(user: User): Promise<AuthResponse> {
    const refresh = this.tokens.createRefreshToken();
    await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt },
    });

    return {
      user: toPublicUser(user),
      tokens: {
        accessToken: await this.tokens.signAccessToken(user.id),
        refreshToken: refresh.token,
        tokenType: "Bearer",
        expiresIn: this.env.ACCESS_TOKEN_TTL_SECONDS,
      },
    };
  }
}
