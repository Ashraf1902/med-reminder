import { z } from "zod";
import { createMedicineSchema } from "./medicine.js";

export const scanStatusSchema = z.enum(["PROCESSING", "READY", "FAILED", "CONFIRMED"]);
export type ScanStatus = z.infer<typeof scanStatusSchema>;

/** One suggestion from OCR. `confidence` is 0-1 from the OCR engine. */
export const ocrFieldSchema = z.object({
  value: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});
export type OcrField = z.infer<typeof ocrFieldSchema>;

export const ocrCandidateSchema = z.object({
  name: ocrFieldSchema,
  strength: ocrFieldSchema,
  form: ocrFieldSchema,
  confidence: z.number().min(0).max(1),
});
export type OcrCandidate = z.infer<typeof ocrCandidateSchema>;

/** The candidate list persisted on a scan's `fields` column. */
export const scanCandidatesSchema = z.array(ocrCandidateSchema);
export type ScanCandidates = z.infer<typeof scanCandidatesSchema>;

/**
 * A scan's `fields` JSON. One photo can contain several medicines; each
 * candidate index is confirmed at most once.
 */
export const scanFieldsSchema = z.object({
  candidates: scanCandidatesSchema,
  confirmed: z.array(z.number().int().nonnegative()),
});
export type ScanFields = z.infer<typeof scanFieldsSchema>;

export const ocrLineSchema = z.object({
  text: z.string().min(1),
  confidence: z.number().min(0).max(1),
  box: z.array(z.tuple([z.number(), z.number()])),
});
export type OcrLine = z.infer<typeof ocrLineSchema>;

/** Response of the private OCR service (`POST /ocr`). */
export const ocrResultSchema = z.object({
  rawText: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  lines: z.array(ocrLineSchema),
  candidates: z.array(ocrCandidateSchema),
});
export type OcrResult = z.infer<typeof ocrResultSchema>;

export const scanSchema = z.object({
  id: z.string().min(1),
  status: scanStatusSchema,
  rawText: z.string().nullable(),
  candidates: z.array(ocrCandidateSchema),
  /** Candidate indexes that already produced a medicine. */
  confirmedCandidates: z.array(z.number().int().nonnegative()),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  hasImage: z.boolean(),
});
export type Scan = z.infer<typeof scanSchema>;

/**
 * The body is exactly what the user checked in the review screen. The OCR
 * suggestion is never used as a fallback. `candidateIndex` selects which
 * suggestion this confirmation replaces when one photo has several medicines.
 */
export const confirmScanSchema = createMedicineSchema.extend({
  candidateIndex: z.number().int().nonnegative().optional(),
});
export type ConfirmScanInput = z.infer<typeof confirmScanSchema>;
