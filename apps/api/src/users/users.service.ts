import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { PublicUser, UpdateMeInput } from "@med/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import { PasswordService } from "../auth/password.service.js";
import { toPublicUser } from "./user.mapper.js";

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  /** Loads the profile of the authenticated user only. */
  async getOwnProfile(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw this.notFound();
    }
    return toPublicUser(user);
  }

  async updateOwnProfile(userId: string, input: UpdateMeInput): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw this.notFound();
    }

    let passwordHash: string | undefined;
    if (input.newPassword) {
      const matches = await this.passwords.verify(user.passwordHash, input.currentPassword ?? "");
      if (!matches) {
        throw new BadRequestException({
          code: "INVALID_CURRENT_PASSWORD",
          message: "Current password is incorrect",
        });
      }
      passwordHash = await this.passwords.hash(input.newPassword);
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        name: input.name,
        timezone: input.timezone,
        passwordHash,
      },
    });

    if (passwordHash) {
      // Other sessions must not survive a password change.
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return toPublicUser(updated);
  }

  /** Deletes the account and, by cascade, every row that belongs to it. */
  async deleteOwnAccount(userId: string): Promise<void> {
    const deleted = await this.prisma.user.deleteMany({ where: { id: userId } });
    if (deleted.count === 0) {
      throw this.notFound();
    }
  }

  private notFound(): NotFoundException {
    return new NotFoundException({ code: "USER_NOT_FOUND", message: "User not found" });
  }
}
