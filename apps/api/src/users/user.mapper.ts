import { Injectable } from "@nestjs/common";
import type { PublicUser } from "@med/shared";
import type { User } from "../generated/prisma/client.js";

/** Maps a database row to the public API shape. Never exposes passwordHash. */
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    timezone: user.timezone,
    createdAt: user.createdAt.toISOString(),
  };
}

@Injectable()
export class UserMapper {
  toPublic(user: User): PublicUser {
    return toPublicUser(user);
  }
}
