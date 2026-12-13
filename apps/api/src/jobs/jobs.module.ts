import { Module } from "@nestjs/common";
import { DosesModule } from "../doses/doses.module.js";
import { DoseJobs } from "./dose.jobs.js";

@Module({
  imports: [DosesModule],
  providers: [DoseJobs],
})
export class JobsModule {}
