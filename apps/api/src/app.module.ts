import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller.js";
import { AuthModule } from "./auth/auth.module.js";
import { ConfigModule } from "./config/config.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { SecurityModule } from "./security/security.module.js";
import { UsersModule } from "./users/users.module.js";

@Module({
  imports: [ConfigModule, PrismaModule, SecurityModule, AuthModule, UsersModule],
  controllers: [HealthController],
})
export class AppModule {}
