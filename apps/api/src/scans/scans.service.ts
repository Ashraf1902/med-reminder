import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";
import type { ConfirmScanInput, Medicine, Scan } from "@med/shared";
import { ENV, type Env } from "../config/env.js";
import { toMedicine, type ScheduleRow } from "../medicines/medicine.mapper.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { OcrClient } from "./ocr.client.js";
import { ScanImageService, MAX_UPLOAD_BYTES } from "./scan-image.service.js";
import { ScanImageStore } from "./scan-image.store.js";
import { readScanFields, toScan } from "./scan.mapper.js";

const NO_SCHEDULES: ScheduleRow[] = [];

function scanNotFound(): NotFoundException {
  return new NotFoundException({ code: "SCAN_NOT_FOUND", message: "Scan not found" });
}

function conflict(code: string, message: string): ConflictException {
  return new ConflictException({ code, message });
}

function isWriteConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2034"
  );
}

@Injectable()
export class ScansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ocr: OcrClient,
    private readonly images: ScanImageService,
    private readonly store: ScanImageStore,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Validates and stores the photo, runs OCR and records a draft scan. An OCR
   * failure still returns a FAILED scan so the app can offer manual entry.
   */
  async create(userId: string, file?: Express.Multer.File): Promise<Scan> {
    if (!file) {
      throw new BadRequestException({
        code: "IMAGE_REQUIRED",
        message: "Attach one JPEG or PNG image",
      });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new PayloadTooLargeException({
        code: "IMAGE_TOO_LARGE",
        message: "Images must be 8 MB or smaller",
      });
    }

    const normalized = await this.images.normalize(file.buffer);
    const expiresAt = new Date(Date.now() + this.env.SCAN_TTL_HOURS * 60 * 60 * 1000);
    const scan = await this.prisma.scan.create({
      data: { userId, imageKey: "", status: "PROCESSING", expiresAt },
    });

    const imageKey = `${scan.id}.jpg`;
    try {
      await this.store.save(imageKey, normalized);
      await this.prisma.scan.update({ where: { id: scan.id }, data: { imageKey } });
    } catch {
      await this.prisma.scan.delete({ where: { id: scan.id } }).catch(() => undefined);
      throw new InternalServerErrorException({
        code: "SCAN_STORAGE_FAILED",
        message: "The photo could not be stored",
      });
    }

    try {
      const result = await this.ocr.recognize(normalized);
      const ready = await this.prisma.scan.update({
        where: { id: scan.id },
        data: {
          status: "READY",
          rawText: result.rawText,
          fields: { candidates: result.candidates, confirmed: [] },
        },
      });
      return toScan(ready);
    } catch {
      // No OCR text or error details in logs; the user can type the fields.
      const failed = await this.prisma.scan.update({
        where: { id: scan.id },
        data: { status: "FAILED" },
      });
      return toScan(failed);
    }
  }

  async get(userId: string, scanId: string): Promise<Scan> {
    const row = await this.prisma.scan.findFirst({ where: { id: scanId, userId } });
    if (!row) {
      throw scanNotFound();
    }
    return toScan(row);
  }

  /**
   * Returns the stored photo so the review screen can show it next to the
   * fields. Owner-only; the key never leaves the API.
   */
  async getImage(userId: string, scanId: string): Promise<Buffer> {
    const row = await this.prisma.scan.findFirst({
      where: { id: scanId, userId },
      select: { imageKey: true },
    });
    if (!row) {
      throw scanNotFound();
    }
    const image = row.imageKey.length > 0 ? await this.store.read(row.imageKey) : null;
    if (!image) {
      throw scanNotFound();
    }
    return image;
  }

  /**
   * Creates one medicine from the fields the user checked. A photo with several
   * candidates is confirmed one index at a time; the photo is removed only when
   * every suggestion is done. The read, insert and confirmation share one
   * serializable transaction so a candidate can never produce two medicines.
   */
  async confirm(userId: string, scanId: string, input: ConfirmScanInput): Promise<Medicine> {
    try {
      const outcome = await this.prisma.$transaction(
        async (tx) => {
          const scan = await tx.scan.findFirst({ where: { id: scanId, userId } });
          if (!scan) {
            throw scanNotFound();
          }
          if (scan.status === "CONFIRMED") {
            throw conflict("SCAN_ALREADY_CONFIRMED", "This scan was already confirmed");
          }
          if (scan.status === "PROCESSING") {
            throw conflict("SCAN_NOT_READY", "This scan is still processing");
          }

          const fields = readScanFields(scan.fields);
          const candidates = fields.candidates;
          let candidateIndex: number | undefined;

          if (candidates.length > 0) {
            candidateIndex = input.candidateIndex ?? (candidates.length === 1 ? 0 : undefined);
            if (candidateIndex === undefined) {
              throw new BadRequestException({
                code: "CANDIDATE_REQUIRED",
                message: "Choose which suggested medicine to confirm",
              });
            }
            if (candidateIndex >= candidates.length) {
              throw new BadRequestException({
                code: "CANDIDATE_INVALID",
                message: "That suggestion does not exist",
              });
            }
            if (fields.confirmed.includes(candidateIndex)) {
              throw conflict("SCAN_CANDIDATE_CONFIRMED", "That suggestion was already confirmed");
            }
          } else if (input.candidateIndex !== undefined) {
            throw new BadRequestException({
              code: "CANDIDATE_INVALID",
              message: "This scan has no suggestions",
            });
          }

          const confirmed =
            candidateIndex === undefined ? fields.confirmed : [...fields.confirmed, candidateIndex];
          const fullyConfirmed = candidates.length === 0 || confirmed.length >= candidates.length;

          const medicine = await tx.medicine.create({
            data: {
              userId,
              name: input.name,
              strength: input.strength ?? null,
              form: input.form ?? null,
              notes: input.notes ?? null,
            },
          });

          await tx.scan.update({
            where: { id: scan.id },
            data: {
              status: fullyConfirmed ? "CONFIRMED" : "READY",
              fields: { candidates, confirmed },
            },
          });

          return { medicine, imageKey: scan.imageKey, removeImage: fullyConfirmed };
        },
        { isolationLevel: "Serializable" },
      );

      if (outcome.removeImage) {
        await this.store.remove(outcome.imageKey);
      }
      return toMedicine(outcome.medicine, NO_SCHEDULES);
    } catch (error) {
      if (isWriteConflict(error)) {
        throw conflict("SCAN_CONFLICT", "The scan changed while confirming; try again");
      }
      throw error;
    }
  }

  /** Deletes expired scans and their photos. Confirmed medicines are untouched. */
  async cleanupExpired(now: Date = new Date()): Promise<number> {
    const expired = await this.prisma.scan.findMany({
      where: { expiresAt: { lte: now } },
      select: { id: true, imageKey: true },
    });
    if (expired.length === 0) {
      return 0;
    }

    await Promise.all(expired.map((scan) => this.store.remove(scan.imageKey)));
    const result = await this.prisma.scan.deleteMany({
      where: { id: { in: expired.map((scan) => scan.id) } },
    });
    return result.count;
  }
}
