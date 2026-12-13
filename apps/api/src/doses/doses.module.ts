import { Module } from "@nestjs/common";
import { StatsController } from "../stats/stats.controller.js";
import { StatsService } from "../stats/stats.service.js";
import { DoseGenerationService } from "./dose-generation.service.js";
import { DosesController } from "./doses.controller.js";
import { DosesService } from "./doses.service.js";
import { MissedDoseService } from "./missed-dose.service.js";

@Module({
  controllers: [DosesController, StatsController],
  providers: [DoseGenerationService, MissedDoseService, DosesService, StatsService],
  exports: [DoseGenerationService, MissedDoseService],
})
export class DosesModule {}
