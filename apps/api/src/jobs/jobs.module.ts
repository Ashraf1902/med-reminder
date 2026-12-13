import { Module } from "@nestjs/common";
import { DosesModule } from "../doses/doses.module.js";
import { ScansModule } from "../scans/scans.module.js";
import { DoseJobs } from "./dose.jobs.js";
import { ScanJobs } from "./scan.jobs.js";

@Module({
  imports: [DosesModule, ScansModule],
  providers: [DoseJobs, ScanJobs],
})
export class JobsModule {}
