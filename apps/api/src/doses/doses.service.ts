import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Dose, DoseListQuery, PaginatedDoses, TakeDoseInput } from "@med/shared";
import { PrismaService } from "../prisma/prisma.service.js";
import { toDose } from "../medicines/medicine.mapper.js";

const DOSE_INCLUDE = {
  medicine: { select: { name: true } },
  schedule: { select: { doseText: true } },
} as const;

function notFound(): NotFoundException {
  return new NotFoundException({ code: "DOSE_NOT_FOUND", message: "Dose not found" });
}

@Injectable()
export class DosesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, query: DoseListQuery): Promise<PaginatedDoses> {
    const where = {
      userId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.medicineId ? { medicineId: query.medicineId } : {}),
      ...(query.from || query.to
        ? {
            scheduledAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.doseEvent.findMany({
        where,
        include: DOSE_INCLUDE,
        orderBy: { scheduledAt: "desc" },
        skip: query.offset,
        take: query.limit,
      }),
      this.prisma.doseEvent.count({ where }),
    ]);

    return {
      items: rows.map(toDose),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /** Idempotent: taking an already-taken dose keeps its original takenAt. */
  async take(userId: string, doseId: string, input: TakeDoseInput): Promise<Dose> {
    const dose = await this.prisma.doseEvent.findFirst({
      where: { id: doseId, userId },
      include: DOSE_INCLUDE,
    });
    if (!dose) {
      throw notFound();
    }
    if (dose.status === "TAKEN") {
      return toDose(dose);
    }

    const takenAt = input.takenAt ?? new Date();
    if (takenAt.getTime() > Date.now() + 5 * 60_000) {
      throw new BadRequestException({
        code: "TAKEN_AT_IN_FUTURE",
        message: "takenAt cannot be in the future",
      });
    }

    const updated = await this.prisma.doseEvent.update({
      where: { id: dose.id },
      data: { status: "TAKEN", takenAt },
      include: DOSE_INCLUDE,
    });
    return toDose(updated);
  }

  /**
   * Puts a dose back to PENDING, or to MISSED when its grace period has already
   * passed. Idempotent for doses that are not TAKEN.
   */
  async undo(userId: string, doseId: string, graceMinutes: number): Promise<Dose> {
    const dose = await this.prisma.doseEvent.findFirst({
      where: { id: doseId, userId },
      include: DOSE_INCLUDE,
    });
    if (!dose) {
      throw notFound();
    }
    if (dose.status !== "TAKEN") {
      return toDose(dose);
    }

    const cutoff = Date.now() - graceMinutes * 60_000;
    const status = dose.scheduledAt.getTime() < cutoff ? "MISSED" : "PENDING";

    const updated = await this.prisma.doseEvent.update({
      where: { id: dose.id },
      data: { status, takenAt: null },
      include: DOSE_INCLUDE,
    });
    return toDose(updated);
  }
}
