import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ENV, type Env } from "../config/env.js";
import { ScansService } from "../scans/scans.service.js";

@Injectable()
export class ScanJobs {
  private readonly logger = new Logger(ScanJobs.name);

  constructor(
    private readonly scans: ScansService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Unconfirmed scans and their photos disappear 24 hours after upload. */
  @Cron(CronExpression.EVERY_HOUR)
  async cleanupExpired(): Promise<void> {
    if (this.env.NODE_ENV === "test") {
      return;
    }
    try {
      const count = await this.scans.cleanupExpired();
      if (count > 0) {
        this.logger.log(`deleted ${count} expired scans`);
      }
    } catch {
      this.logger.error("scan cleanup failed");
    }
  }
}
