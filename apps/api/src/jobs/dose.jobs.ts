import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { ENV, type Env } from "../config/env.js";
import { DoseGenerationService } from "../doses/dose-generation.service.js";
import { MissedDoseService } from "../doses/missed-dose.service.js";

@Injectable()
export class DoseJobs {
  private readonly logger = new Logger(DoseJobs.name);

  constructor(
    private readonly generation: DoseGenerationService,
    private readonly missed: MissedDoseService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Keeps every user's next 14 local days populated. */
  @Cron("10 * * * *")
  async extendDoses(): Promise<void> {
    if (this.env.NODE_ENV === "test") {
      return;
    }
    try {
      const created = await this.generation.generateAll();
      this.logger.log(`dose generation created ${created} events`);
    } catch {
      // No user data in logs: only the job name.
      this.logger.error("dose generation failed");
    }
  }

  /** PENDING becomes MISSED after the configured grace period. */
  @Cron("*/10 * * * *")
  async markMissed(): Promise<void> {
    if (this.env.NODE_ENV === "test") {
      return;
    }
    try {
      const count = await this.missed.markMissed(new Date(), this.env.DOSE_MISS_GRACE_MINUTES);
      if (count > 0) {
        this.logger.log(`marked ${count} doses missed`);
      }
    } catch {
      this.logger.error("missed-dose job failed");
    }
  }
}
