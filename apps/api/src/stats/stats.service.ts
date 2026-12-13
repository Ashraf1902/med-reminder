import { Injectable } from "@nestjs/common";
import type { AdherenceQuery, AdherenceStats } from "@med/shared";
import { PrismaService } from "../prisma/prisma.service.js";

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  async adherence(userId: string, query: AdherenceQuery): Promise<AdherenceStats> {
    const grouped = await this.prisma.doseEvent.groupBy({
      by: ["status"],
      where: {
        userId,
        scheduledAt: { gte: query.from, lte: query.to },
      },
      _count: { _all: true },
    });

    const counts = { PENDING: 0, TAKEN: 0, MISSED: 0 };
    for (const row of grouped) {
      counts[row.status] = row._count._all;
    }

    const judged = counts.TAKEN + counts.MISSED;
    const adherencePercent = judged === 0 ? 0 : Math.round((counts.TAKEN / judged) * 100);

    return {
      from: query.from.toISOString(),
      to: query.to.toISOString(),
      taken: counts.TAKEN,
      missed: counts.MISSED,
      pending: counts.PENDING,
      adherencePercent,
    };
  }
}
