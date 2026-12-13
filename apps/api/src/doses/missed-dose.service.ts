import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../config/env.js";
import { PrismaService } from "../prisma/prisma.service.js";

@Injectable()
export class MissedDoseService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * PENDING doses older than the grace period become MISSED. `now` is a
   * parameter so the job can be tested without waiting two hours.
   */
  async markMissed(now: Date = new Date(), graceMinutes?: number): Promise<number> {
    const grace = graceMinutes ?? this.env.DOSE_MISS_GRACE_MINUTES;
    const cutoff = new Date(now.getTime() - grace * 60_000);

    const result = await this.prisma.doseEvent.updateMany({
      where: { status: "PENDING", scheduledAt: { lt: cutoff } },
      data: { status: "MISSED" },
    });
    return result.count;
  }
}
