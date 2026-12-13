import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { HealthController } from "./health.controller.js";
import { AuthModule } from "./auth/auth.module.js";
import { ConfigModule } from "./config/config.module.js";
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
})
export class AppModule {}
