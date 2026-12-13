import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API_PREFIX, type Medicine, type Scan } from "@med/shared";
import request from "supertest";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ScansService } from "../src/scans/scans.service.js";
import {
  bearer,
  createTestApp,
  registerUser,
  resetDatabase,
  type TestContext,
} from "./helpers/db.js";

let ctx: TestContext;
let server: Server;
let storageDir: string;
let jpeg: Buffer;
let ocrMode: "ok" | "two" | "fail" | "invalid" | "slow" = "ok";

const OCR_OK = {
  rawText: "AMOXICILLIN\n500 mg\ncapsules",
  width: 40,
  height: 30,
  lines: [
    {
      text: "AMOXICILLIN",
      confidence: 0.99,
      box: [
        [0, 0],
        [40, 0],
        [40, 10],
        [0, 10],
      ],
    },
  ],
  candidates: [
    {
      name: { value: "AMOXICILLIN", confidence: 0.99 },
      strength: { value: "500 mg", confidence: 0.98 },
      form: { value: "capsule", confidence: 0.97 },
      confidence: 0.98,
    },
  ],
};

const OCR_TWO = {
  ...OCR_OK,
  rawText: "AMOXICILLIN\n500 mg\ncapsules\nPARACETAMOL\n250 mg\ntablets",
  candidates: [
    OCR_OK.candidates[0],
    {
      name: { value: "PARACETAMOL", confidence: 0.97 },
      strength: { value: "250 mg", confidence: 0.96 },
      form: { value: "tablet", confidence: 0.95 },
      confidence: 0.96,
    },
  ],
};

function startOcrStub(): Promise<number> {
  server = createServer((req, res) => {
    res.on("error", () => undefined);
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      if (req.method !== "POST" || req.url !== "/ocr") {
        res.writeHead(404).end();
        return;
      }

      if (ocrMode === "fail") {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ code: "OCR_UNAVAILABLE", message: "down" }));
        return;
      }
      if (ocrMode === "invalid") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ rawText: "not the contract" }));
        return;
      }
      if (ocrMode === "slow") {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify(OCR_OK));
          }
        }, 2000);
        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(ocrMode === "two" ? OCR_TWO : OCR_OK));
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("the OCR stub did not bind a TCP port"));
        return;
      }
      resolve(address.port);
    });
  });
}

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), "med-scans-"));
  const port = await startOcrStub();
  process.env.OCR_SERVICE_URL = `http://127.0.0.1:${port}`;
  process.env.OCR_SERVICE_TIMEOUT_MS = "500";
  process.env.SCAN_STORAGE_DIR = storageDir;

  jpeg = await sharp({
    create: { width: 40, height: 30, channels: 3, background: "#ffffff" },
  })
    .jpeg()
    .toBuffer();

  ctx = await createTestApp();
});

afterAll(async () => {
  await ctx.close();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(storageDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetDatabase(ctx.prisma);
  await rm(storageDir, { recursive: true, force: true });
  ocrMode = "ok";
});

function upload(token: string, body: Buffer = jpeg, filename = "box.jpg") {
  return request(ctx.app.getHttpServer())
    .post(`${API_PREFIX}/scans`)
    .set("Authorization", bearer(token))
    .attach("file", body, { filename, contentType: "image/jpeg" });
}

function confirm(token: string, scanId: string, body: Record<string, unknown>) {
  return request(ctx.app.getHttpServer())
    .post(`${API_PREFIX}/scans/${scanId}/confirm`)
    .set("Authorization", bearer(token))
    .send(body);
}

async function storedImages(): Promise<string[]> {
  return readdir(storageDir).catch(() => []);
}

describe("scan authentication", () => {
  it("requires a token for every route", async () => {
    await request(ctx.app.getHttpServer()).post(`${API_PREFIX}/scans`).expect(401);
    await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/scans/x`).expect(401);
    await request(ctx.app.getHttpServer()).get(`${API_PREFIX}/scans/x/image`).expect(401);
    await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/scans/x/confirm`)
      .send({ name: "Amoxicillin" })
      .expect(401);
  });
});

describe("scan upload", () => {
  it("rejects a missing file", async () => {
    const auth = await registerUser(ctx.app);

    const response = await request(ctx.app.getHttpServer())
      .post(`${API_PREFIX}/scans`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(400);

    expect(response.body.code).toBe("IMAGE_REQUIRED");
  });

  it("stores the photo and returns OCR candidates without creating a medicine", async () => {
    const auth = await registerUser(ctx.app);

    const response = await upload(auth.tokens.accessToken).expect(201);
    const scan = response.body as Scan;

    expect(scan.status).toBe("READY");
    expect(scan.rawText).toBe(OCR_OK.rawText);
    expect(scan.candidates[0]?.name.value).toBe("AMOXICILLIN");
    expect(scan.hasImage).toBe(true);
    expect(await storedImages()).toEqual([`${scan.id}.jpg`]);
    expect(await ctx.prisma.medicine.count()).toBe(0);

    const fetched = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/scans/${scan.id}`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);
    expect(fetched.body).toMatchObject({ id: scan.id, status: "READY", hasImage: true });
  });

  it("serves the stored photo to its owner only", async () => {
    const owner = await registerUser(ctx.app);
    const other = await registerUser(ctx.app);
    const scan = (await upload(owner.tokens.accessToken).expect(201)).body as Scan;

    const image = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/scans/${scan.id}/image`)
      .set("Authorization", bearer(owner.tokens.accessToken))
      .expect(200);

    expect(image.headers["content-type"]).toContain("image/jpeg");
    expect(image.headers["cache-control"]).toBe("private, no-store");
    const bytes = Buffer.isBuffer(image.body) ? image.body : Buffer.from(image.body);
    expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

    const forbidden = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/scans/${scan.id}/image`)
      .set("Authorization", bearer(other.tokens.accessToken));
    expect(forbidden.status).toBe(404);
    expect(forbidden.body.code).toBe("SCAN_NOT_FOUND");
  });

  it("rejects files whose real type is not JPEG or PNG", async () => {
    const auth = await registerUser(ctx.app);

    for (const [body, filename] of [
      [Buffer.from("not an image"), "box.jpg"],
      [Buffer.from("GIF89a...."), "box.gif"],
      [Buffer.from("%PDF-1.7\n"), "box.pdf"],
    ] as const) {
      const response = await upload(auth.tokens.accessToken, body, filename).expect(415);
      expect(response.body.code).toBe("UNSUPPORTED_IMAGE");
    }

    expect(await ctx.prisma.scan.count()).toBe(0);
    expect(await storedImages()).toEqual([]);
  });

  it("rejects files over 8 MB", async () => {
    const auth = await registerUser(ctx.app);

    const response = await upload(auth.tokens.accessToken, Buffer.alloc(8 * 1024 * 1024 + 1));

    expect(response.status).toBe(413);
    expect(await ctx.prisma.scan.count()).toBe(0);
  });
});

describe("scan isolation", () => {
  it("never lets another user read or confirm a scan", async () => {
    const a = await registerUser(ctx.app);
    const b = await registerUser(ctx.app);
    const scan = (await upload(a.tokens.accessToken).expect(201)).body as Scan;

    const read = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/scans/${scan.id}`)
      .set("Authorization", bearer(b.tokens.accessToken))
      .expect(404);
    expect(read.body.code).toBe("SCAN_NOT_FOUND");

    await confirm(b.tokens.accessToken, scan.id, { name: "Stolen Medicine" }).expect(404);
    expect(await ctx.prisma.medicine.count()).toBe(0);

    const own = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/scans/${scan.id}`)
      .set("Authorization", bearer(a.tokens.accessToken))
      .expect(200);
    expect(own.body.status).toBe("READY");
  });
});

describe("scan confirmation", () => {
  it("creates exactly one medicine and deletes the photo", async () => {
    const auth = await registerUser(ctx.app);
    const scan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;

    const response = await confirm(auth.tokens.accessToken, scan.id, {
      name: "Amoxicillin",
      strength: "500 mg",
      form: "capsule",
      notes: "After food",
    }).expect(201);

    const medicine = response.body as Medicine;
    expect(medicine).toMatchObject({
      name: "Amoxicillin",
      strength: "500 mg",
      form: "capsule",
      schedule: null,
    });
    expect(await ctx.prisma.medicine.count()).toBe(1);

    const stored = await ctx.prisma.scan.findUniqueOrThrow({ where: { id: scan.id } });
    expect(stored.status).toBe("CONFIRMED");
    expect(await storedImages()).toEqual([]);

    const after = await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/scans/${scan.id}`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(200);
    expect(after.body).toMatchObject({ status: "CONFIRMED", hasImage: false });

    await request(ctx.app.getHttpServer())
      .get(`${API_PREFIX}/scans/${scan.id}/image`)
      .set("Authorization", bearer(auth.tokens.accessToken))
      .expect(404);

    const again = await confirm(auth.tokens.accessToken, scan.id, { name: "Again" });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("SCAN_ALREADY_CONFIRMED");
    expect(await ctx.prisma.medicine.count()).toBe(1);
  });

  it("confirms each candidate once and keeps the photo until the last one", async () => {
    const auth = await registerUser(ctx.app);
    ocrMode = "two";
    const scan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;

    expect(scan.candidates).toHaveLength(2);
    expect(scan.confirmedCandidates).toEqual([]);

    const first = await confirm(auth.tokens.accessToken, scan.id, {
      name: "Amoxicillin",
      strength: "500 mg",
      candidateIndex: 0,
    }).expect(201);
    expect((first.body as Medicine).name).toBe("Amoxicillin");

    const afterFirst = await ctx.prisma.scan.findUniqueOrThrow({ where: { id: scan.id } });
    expect(afterFirst.status).toBe("READY");
    expect(afterFirst.fields).toMatchObject({ confirmed: [0] });
    expect(await storedImages()).toEqual([`${scan.id}.jpg`]);

    const repeated = await confirm(auth.tokens.accessToken, scan.id, {
      name: "Amoxicillin again",
      candidateIndex: 0,
    });
    expect(repeated.status).toBe(409);
    expect(repeated.body.code).toBe("SCAN_CANDIDATE_CONFIRMED");
    expect(await ctx.prisma.medicine.count()).toBe(1);

    const missing = await confirm(auth.tokens.accessToken, scan.id, { name: "No index" });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("CANDIDATE_REQUIRED");

    const invalid = await confirm(auth.tokens.accessToken, scan.id, {
      name: "Out of range",
      candidateIndex: 2,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("CANDIDATE_INVALID");

    const second = await confirm(auth.tokens.accessToken, scan.id, {
      name: "Paracetamol",
      strength: "250 mg",
      candidateIndex: 1,
    }).expect(201);
    expect((second.body as Medicine).name).toBe("Paracetamol");

    const finished = await ctx.prisma.scan.findUniqueOrThrow({ where: { id: scan.id } });
    expect(finished.status).toBe("CONFIRMED");
    expect(finished.fields).toMatchObject({ confirmed: [0, 1] });
    expect(await storedImages()).toEqual([]);
    expect(await ctx.prisma.medicine.count()).toBe(2);

    const extra = await confirm(auth.tokens.accessToken, scan.id, { name: "Extra" });
    expect(extra.status).toBe(409);
    expect(extra.body.code).toBe("SCAN_ALREADY_CONFIRMED");
  });

  it("validates the confirmed fields", async () => {
    const auth = await registerUser(ctx.app);
    const scan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;

    const response = await confirm(auth.tokens.accessToken, scan.id, { strength: "500 mg" });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_ERROR");
    expect(await ctx.prisma.medicine.count()).toBe(0);
    expect(await ctx.prisma.scan.findUniqueOrThrow({ where: { id: scan.id } })).toMatchObject({
      status: "READY",
    });
  });

  it("refuses a scan that is still processing", async () => {
    const auth = await registerUser(ctx.app);
    const row = await ctx.prisma.scan.create({
      data: {
        userId: auth.user.id,
        imageKey: "processing.jpg",
        status: "PROCESSING",
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    const response = await confirm(auth.tokens.accessToken, row.id, { name: "Amoxicillin" });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe("SCAN_NOT_READY");
    expect(await ctx.prisma.medicine.count()).toBe(0);
  });
});

describe("OCR failures", () => {
  it("returns a FAILED scan and still allows manual confirmation", async () => {
    const auth = await registerUser(ctx.app);
    ocrMode = "fail";

    const scan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;
    expect(scan.status).toBe("FAILED");
    expect(scan.candidates).toEqual([]);
    expect(scan.rawText).toBeNull();
    expect(await ctx.prisma.medicine.count()).toBe(0);

    const response = await confirm(auth.tokens.accessToken, scan.id, {
      name: "Typed By User",
      strength: "250 mg",
    }).expect(201);
    expect((response.body as Medicine).name).toBe("Typed By User");
    expect(await ctx.prisma.medicine.count()).toBe(1);
  });

  it("treats a timeout as a failed scan, not a dead end", async () => {
    const auth = await registerUser(ctx.app);
    ocrMode = "slow";

    const scan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;

    expect(scan.status).toBe("FAILED");
    expect(scan.hasImage).toBe(true);
  });

  it("treats an invalid OCR payload as a failed scan", async () => {
    const auth = await registerUser(ctx.app);
    ocrMode = "invalid";

    const scan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;

    expect(scan.status).toBe("FAILED");
    expect(scan.candidates).toEqual([]);
  });
});

describe("expired scans", () => {
  it("deletes expired rows and photos but keeps fresh scans", async () => {
    const auth = await registerUser(ctx.app);
    const oldScan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;
    const freshScan = (await upload(auth.tokens.accessToken).expect(201)).body as Scan;

    await ctx.prisma.scan.update({
      where: { id: oldScan.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const deleted = await ctx.app.get(ScansService).cleanupExpired();

    expect(deleted).toBe(1);
    expect(await ctx.prisma.scan.findUnique({ where: { id: oldScan.id } })).toBeNull();
    expect(await ctx.prisma.scan.findUnique({ where: { id: freshScan.id } })).not.toBeNull();
    expect(await storedImages()).toEqual([`${freshScan.id}.jpg`]);
  });
});
