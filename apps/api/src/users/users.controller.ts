import { Body, Controller, Delete, Get, HttpCode, Patch, UseGuards } from "@nestjs/common";
import { updateMeSchema, type PublicUser, type UpdateMeInput } from "@med/shared";
import { AccessTokenGuard } from "../auth/access-token.guard.js";
import { CurrentUserId } from "../auth/current-user.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { UsersService } from "./users.service.js";

@Controller("me")
@UseGuards(AccessTokenGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  getMe(@CurrentUserId() userId: string): Promise<PublicUser> {
    return this.users.getOwnProfile(userId);
  }

  @Patch()
  updateMe(
    @CurrentUserId() userId: string,
    @Body(new ZodValidationPipe(updateMeSchema)) body: UpdateMeInput,
  ): Promise<PublicUser> {
    return this.users.updateOwnProfile(userId, body);
  }

  @Delete()
  @HttpCode(204)
  async deleteMe(@CurrentUserId() userId: string): Promise<void> {
    await this.users.deleteOwnAccount(userId);
  }
}
