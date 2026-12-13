import { Inject, Injectable } from "@nestjs/common";
import { Temporal } from "@js-temporal/polyfill";
import { ENV, type Env } from "../config/env.js";
import { PrismaService } from "../prisma/prisma.service.js";
import {
  dateColumnToIso,
  eachPlainDate,
  localDateString,
  localTimeToInstant,
  parsePlainDate,
} from "../common/time.js";

const DEFAULT_WINDOW_DAYS = 14;
const MAX_WINDOW_DAYS = 60;

interface DoseRow {
  userId: string;
  medicineId: string;
  scheduleId: string;
  scheduledAt: Date;
}

/**
 * Generates PENDING DoseEvents from schedules. The unique constraint on
 * (scheduleId, scheduledAt) plus `skipDuplicates` makes every run idempotent.
 */
@Injectable()
export class DoseGenerationService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Extends one schedule by `windowDays` from the user's local today. */
  async generateForSchedule(
    scheduleId: string,
    now: Date = new Date(),
    windowDays = DEFAULT_WINDOW_DAYS,
  ): Promise<number> {
    const days = Math.min(Math.max(windowDays, 1), MAX_WINDOW_DAYS);
    const schedule = await this.prisma.schedule.findFirst({
      where: { id: scheduleId, deletedAt: null, medicine: { deletedAt: null } },
      select: {
        id: true,
        medicineId: true,
        timesOfDay: true,
        daysOfWeek: true,
        startDate: true,
        endDate: true,
        medicine: { select: { userId: true, user: { select: { timezone: true } } } },
      },
    });

    if (!schedule) {
      return 0;
    }

    const timeZone = schedule.medicine.user.timezone;
    let localToday: Temporal.PlainDate;
    try {
      localToday = parsePlainDate(localDateString(now, timeZone));
    } catch {
      // An invalid zone on the account must not stop the job for everyone else.
      return 0;
    }

    // `days` local days starting today, inclusive.
    const windowEnd = localToday.add({ days: days - 1 });
    const start = parsePlainDate(dateColumnToIso(schedule.startDate));
    const end = schedule.endDate ? parsePlainDate(dateColumnToIso(schedule.endDate)) : windowEnd;

    const from = Temporal.PlainDate.compare(start, localToday) > 0 ? start : localToday;
    const to = Temporal.PlainDate.compare(end, windowEnd) < 0 ? end : windowEnd;

    if (Temporal.PlainDate.compare(from, to) > 0) {
      return 0;
    }

    const rows: DoseRow[] = [];
    for (const date of eachPlainDate(from, to)) {
      if (schedule.daysOfWeek.length > 0 && !schedule.daysOfWeek.includes(date.dayOfWeek)) {
        continue;
      }
      for (const time of schedule.timesOfDay) {
        rows.push({
          userId: schedule.medicine.userId,
          medicineId: schedule.medicineId,
          scheduleId: schedule.id,
          scheduledAt: localTimeToInstant(date, time, timeZone),
        });
      }
    }

    if (rows.length === 0) {
      return 0;
    }

    const result = await this.prisma.doseEvent.createMany({
      data: rows,
      skipDuplicates: true,
    });
    return result.count;
  }

  async generateForUser(userId: string, now: Date = new Date()): Promise<number> {
    const schedules = await this.prisma.schedule.findMany({
      where: { deletedAt: null, medicine: { userId, deletedAt: null } },
      select: { id: true },
    });

    let created = 0;
    for (const schedule of schedules) {
      created += await this.generateForSchedule(schedule.id, now);
    }
    return created;
  }

  async generateAll(now: Date = new Date()): Promise<number> {
    const users = await this.prisma.user.findMany({ select: { id: true } });
    let created = 0;
    for (const user of users) {
      created += await this.generateForUser(user.id, now);
    }
    return created;
  }

  get graceMinutes(): number {
    return this.env.DOSE_MISS_GRACE_MINUTES;
  }
}
