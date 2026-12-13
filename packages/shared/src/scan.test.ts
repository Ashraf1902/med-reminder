import { describe, expect, it } from "vitest";
import {
  confirmScanSchema,
  ocrResultSchema,
  scanCandidatesSchema,
  scanFieldsSchema,
  scanSchema,
} from "./scan.js";

const field = (value: string | null, confidence = 0.9) => ({ value, confidence });

const candidate = {
  name: field("Amoxicillin", 0.98),
  strength: field("500 mg"),
  form: field("capsule"),
  confidence: 0.96,
};

const result = {
  rawText: "Amoxicillin\n500 mg\ncapsules",
  width: 1000,
  height: 1400,
  lines: [
    {
      text: "Amoxicillin",
      confidence: 0.98,
      box: [
        [10, 10],
        [200, 10],
        [200, 60],
        [10, 60],
      ],
    },
  ],
  candidates: [candidate],
};

describe("ocrResultSchema", () => {
  it("accepts a valid OCR response", () => {
    expect(ocrResultSchema.parse(result)).toMatchObject({
      rawText: "Amoxicillin\n500 mg\ncapsules",
    });
  });

  it("accepts an empty candidate list", () => {
    expect(ocrResultSchema.parse({ ...result, candidates: [], lines: [] }).candidates).toEqual([]);
  });

  it("rejects confidence outside 0-1", () => {
    expect(
      ocrResultSchema.safeParse({
        ...result,
        candidates: [{ ...candidate, confidence: 1.5 }],
      }).success,
    ).toBe(false);
  });

  it("rejects a malformed box point", () => {
    expect(
      ocrResultSchema.safeParse({
        ...result,
        lines: [{ ...result.lines[0], box: [[10]] }],
      }).success,
    ).toBe(false);
  });

  it("rejects an empty line", () => {
    expect(
      ocrResultSchema.safeParse({
        ...result,
        lines: [{ ...result.lines[0], text: "" }],
      }).success,
    ).toBe(false);
  });
});

describe("scanFieldsSchema", () => {
  it("tracks which candidates were confirmed", () => {
    expect(scanFieldsSchema.parse({ candidates: [candidate], confirmed: [0] })).toMatchObject({
      confirmed: [0],
    });
  });

  it("rejects a negative or fractional candidate index", () => {
    expect(scanFieldsSchema.safeParse({ candidates: [], confirmed: [-1] }).success).toBe(false);
    expect(scanFieldsSchema.safeParse({ candidates: [], confirmed: [0.5] }).success).toBe(false);
  });
});

describe("scanSchema", () => {
  const scan = {
    id: "scan_1",
    status: "READY",
    rawText: "Amoxicillin",
    candidates: [candidate],
    confirmedCandidates: [],
    createdAt: "2026-12-13T08:00:00.000Z",
    expiresAt: "2026-12-14T08:00:00.000Z",
    hasImage: true,
  };

  it("accepts a ready scan", () => {
    expect(scanSchema.parse(scan)).toMatchObject({ status: "READY", hasImage: true });
  });

  it("allows a confirmed scan without text", () => {
    expect(
      scanSchema.parse({
        ...scan,
        status: "CONFIRMED",
        rawText: null,
        candidates: [],
        hasImage: false,
      }),
    ).toMatchObject({ status: "CONFIRMED", rawText: null });
  });

  it("rejects an unknown status", () => {
    expect(scanSchema.safeParse({ ...scan, status: "DONE" }).success).toBe(false);
  });
});

describe("scanCandidatesSchema", () => {
  it("accepts a stored candidate list", () => {
    expect(scanCandidatesSchema.parse([candidate])).toHaveLength(1);
  });

  it("accepts an empty list and rejects junk", () => {
    expect(scanCandidatesSchema.parse([])).toEqual([]);
    expect(scanCandidatesSchema.safeParse([{ name: "Amoxicillin" }]).success).toBe(false);
  });
});

describe("confirmScanSchema", () => {
  it("requires a user-entered name", () => {
    expect(confirmScanSchema.safeParse({ name: "Amoxicillin", strength: "500 mg" }).success).toBe(
      true,
    );
    expect(confirmScanSchema.safeParse({ strength: "500 mg" }).success).toBe(false);
    expect(confirmScanSchema.safeParse({ name: "   " }).success).toBe(false);
  });

  it("trims and normalises optional fields", () => {
    expect(
      confirmScanSchema.parse({ name: " Amoxicillin ", strength: " 500 mg ", form: null }),
    ).toEqual({ name: "Amoxicillin", strength: "500 mg", form: null });
  });

  it("accepts an optional candidate index and rejects a negative one", () => {
    expect(confirmScanSchema.parse({ name: "Amoxicillin", candidateIndex: 1 }).candidateIndex).toBe(
      1,
    );
    expect(confirmScanSchema.safeParse({ name: "Amoxicillin", candidateIndex: -1 }).success).toBe(
      false,
    );
  });
});
