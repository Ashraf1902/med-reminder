import { UnsupportedMediaTypeException } from "@nestjs/common";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_IMAGE_DIMENSION, ScanImageService } from "./scan-image.service.js";

const service = new ScanImageService();

async function image(
  width: number,
  height: number,
  format: "png" | "jpeg" = "png",
): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: "#ffffff" },
  })
    .toFormat(format)
    .toBuffer();
}

async function expectUnsupported(data: Buffer): Promise<void> {
  try {
    await service.normalize(data);
  } catch (error) {
    expect(error).toBeInstanceOf(UnsupportedMediaTypeException);
    expect((error as UnsupportedMediaTypeException).getStatus()).toBe(415);
    return;
  }
  throw new Error("expected the image to be rejected");
}

describe("ScanImageService", () => {
  it("re-encodes a PNG as JPEG", async () => {
    const output = await service.normalize(await image(120, 80, "png"));
    const metadata = await sharp(output).metadata();

    expect(metadata.format).toBe("jpeg");
    expect(metadata.width).toBe(120);
    expect(metadata.height).toBe(80);
  });

  it("accepts JPEG and caps the longest side", async () => {
    const output = await service.normalize(await image(3000, 1000, "jpeg"));
    const metadata = await sharp(output).metadata();

    expect(metadata.format).toBe("jpeg");
    expect(metadata.width).toBe(MAX_IMAGE_DIMENSION);
    expect(metadata.height).toBe(733);
  });

  it("applies EXIF orientation", async () => {
    const rotated = await sharp(await image(100, 200, "jpeg"))
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const output = await service.normalize(rotated);
    const metadata = await sharp(output).metadata();

    expect(metadata.width).toBe(200);
    expect(metadata.height).toBe(100);
  });

  it("rejects empty, non-image and undecodable files", async () => {
    await expectUnsupported(Buffer.alloc(0));
    await expectUnsupported(Buffer.from("not an image at all"));
    await expectUnsupported(Buffer.from("GIF89a...."));
    await expectUnsupported(Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]));
  });
});
