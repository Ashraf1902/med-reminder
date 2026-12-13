import { Injectable, NotFoundException } from "@nestjs/common";
import type {
  CreateMedicineInput,
  Medicine,
  MedicineListQuery,
  PaginatedMedicines,
  ScheduleInput,
  UpdateMedicineInput,
} from "@med/shared";
import { isoToDateColumn } from "../common/time.js";
import { DoseGenerationService } from "../doses/dose-generation.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { toMedicine } from "./medicine.mapper.js";

const SCHEDULE_INCLUDE = {
  schedules: {
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" as const },
    take: 1,
  },
} as const;

function notFound(): NotFoundException {
  return new NotFoundException({ code: "MEDICINE_NOT_FOUND", message: "Medicine not found" });
}

@Injectable()
export class MedicinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly generation: DoseGenerationService,
  ) {}

  async list(userId: string, query: MedicineListQuery): Promise<PaginatedMedicines> {
    const where = { userId, deletedAt: null };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.medicine.findMany({
        where,
        include: SCHEDULE_INCLUDE,
        orderBy: { createdAt: "desc" },
        skip: query.offset,
        take: query.limit,
      }),
      this.prisma.medicine.count({ where }),
    ]);

    return {
      items: rows.map((row) => toMedicine(row, row.schedules)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async get(userId: string, medicineId: string): Promise<Medicine> {
    const row = await this.prisma.medicine.findFirst({
      where: { id: medicineId, userId, deletedAt: null },
      include: SCHEDULE_INCLUDE,
    });
    if (!row) {
      throw notFound();
    }
    return toMedicine(row, row.schedules);
  }

  async create(userId: string, input: CreateMedicineInput): Promise<Medicine> {
    const row = await this.prisma.medicine.create({
      data: {
        userId,
        name: input.name,
        strength: input.strength ?? null,
        form: input.form ?? null,
        notes: input.notes ?? null,
      },
      include: SCHEDULE_INCLUDE,
    });
    return toMedicine(row, row.schedules);
  }

  async update(userId: string, medicineId: string, input: UpdateMedicineInput): Promise<Medicine> {
    const existing = await this.prisma.medicine.findFirst({
      where: { id: medicineId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw notFound();
    }

    const row = await this.prisma.medicine.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        strength: input.strength,
        form: input.form,
        notes: input.notes,
        active: input.active,
      },
      include: SCHEDULE_INCLUDE,
    });
    return toMedicine(row, row.schedules);
  }

  /**
   * Soft-deletes the medicine, retires its schedules and removes only future
   * PENDING doses. Taken and missed history stays available.
   */
  async remove(userId: string, medicineId: string): Promise<void> {
    const existing = await this.prisma.medicine.findFirst({
      where: { id: medicineId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw notFound();
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.schedule.updateMany({
        where: { medicineId: existing.id, deletedAt: null },
        data: { deletedAt: now },
      }),
      this.prisma.doseEvent.deleteMany({
        where: {
          medicineId: existing.id,
          status: "PENDING",
          scheduledAt: { gt: now },
        },
      }),
      this.prisma.medicine.update({
        where: { id: existing.id },
        data: { deletedAt: now, active: false },
      }),
    ]);
  }

  /**
   * Creates or replaces the medicine's single schedule. Future PENDING doses
   * are discarded and regenerated from the new times; history is kept.
   */
  async setSchedule(userId: string, medicineId: string, input: ScheduleInput): Promise<Medicine> {
    const medicine = await this.prisma.medicine.findFirst({
      where: { id: medicineId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!medicine) {
      throw notFound();
    }

    const now = new Date();
    const existing = await this.prisma.schedule.findFirst({
      where: { medicineId: medicine.id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });

    const data = {
      timesOfDay: input.timesOfDay,
      daysOfWeek: input.daysOfWeek,
      startDate: isoToDateColumn(input.startDate),
      endDate: input.endDate ? isoToDateColumn(input.endDate) : null,
      doseText: input.doseText,
    };

    await this.prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.doseEvent.deleteMany({
          where: {
            scheduleId: existing.id,
            status: "PENDING",
            scheduledAt: { gt: now },
          },
        });
        await tx.schedule.update({ where: { id: existing.id }, data });
      } else {
        await tx.schedule.create({ data: { ...data, medicineId: medicine.id } });
      }
    });

    const schedule = await this.prisma.schedule.findFirst({
      where: { medicineId: medicine.id, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (schedule) {
      await this.generation.generateForSchedule(schedule.id, now);
    }

    return this.get(userId, medicineId);
  }
}
