import {
  scanCandidatesSchema,
  scanFieldsSchema,
  type Scan,
  type ScanFields,
  type ScanStatus,
} from "@med/shared";

export interface ScanRow {
  id: string;
  status: ScanStatus;
  rawText: string | null;
  fields: unknown;
  createdAt: Date;
  expiresAt: Date;
  imageKey: string;
}

/** Reads the `fields` JSON, including rows written before multi-candidate scans. */
export function readScanFields(fields: unknown): ScanFields {
  const current = scanFieldsSchema.safeParse(fields);
  if (current.success) {
    return current.data;
  }

  const legacy = scanCandidatesSchema.safeParse(fields);
  return {
    candidates: legacy.success ? legacy.data : [],
    confirmed: [],
  };
}

export function toScan(row: ScanRow): Scan {
  const fields = readScanFields(row.fields);
  return {
    id: row.id,
    status: row.status,
    rawText: row.rawText,
    candidates: fields.candidates,
    confirmedCandidates: fields.confirmed,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    // The image is removed when the scan is fully confirmed.
    hasImage: row.status !== "CONFIRMED" && row.imageKey.length > 0,
  };
}
