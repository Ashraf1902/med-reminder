import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { HealthController } from "./health.controller.js";
import { AuthModule } from "./auth/auth.module.js";
import { ConfigModule } from "./config/config.module.js";
import { ENV, type Env } from "./config/env.js";
import { GLOBAL_RATE_LIMIT, RATE_LIMIT_WINDOW_MS } from "./config/rate-limit.js";
import { CsrfGuard } from "./common/csrf.guard.js";
import { MedicinesModule } from "./medicines/medicines.module.js";
import { DosesModule } from "./doses/doses.module.js";
import { JobsModule } from "./jobs/jobs.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { ScansModule } from "./scans/scans.module.js";
import { SecurityModule } from "./security/security.module.js";
import { UsersModule } from "./users/users.module.js";

@Module({
  imports: [
    ConfigModule,
    ThrottlerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        throttlers: [
          {
            name: "default",
            ttl: RATE_LIMIT_WINDOW_MS,
            limit: GLOBAL_RATE_LIMIT,
          },
        ],
        skipIf: () => !env.RATE_LIMIT_ENABLED,
        errorMessage: "Too many requests. Wait a minute and try again.",
      }),
    }),
    PrismaModule,
    SecurityModule,
    ScheduleModule.forRoot(),
    AuthModule,
    UsersModule,
    MedicinesModule,
    DosesModule,
    ScansModule,
    JobsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: CsrfGuard },
  ],
})
export class AppModule {}
