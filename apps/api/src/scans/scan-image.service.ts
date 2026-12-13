import { Injectable, UnsupportedMediaTypeException } from "@nestjs/common";
import sharp from "sharp";

/** Matches the OCR service and the product limit in PLAN.md. */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 2200;
const MAX_INPUT_PIXELS = 40_000_000;
const JPEG_QUALITY = 85;

const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function unsupported(message: string): UnsupportedMediaTypeException {
  return new UnsupportedMediaTypeException({ code: "UNSUPPORTED_IMAGE", message });
}

function startsWith(data: Buffer, magic: readonly number[]): boolean {
  return data.length >= magic.length && magic.every((byte, index) => data[index] === byte);
}

/**
 * Validates the real file type from its bytes (not its name), applies EXIF
 * orientation and re-encodes to JPEG so metadata is dropped before storage or
 * OCR. Throws a 415 for anything that is not a decodable JPEG or PNG.
 */
@Injectable()
export class ScanImageService {
  async normalize(data: Buffer): Promise<Buffer> {
    if (data.length === 0) {
      throw unsupported("The image is empty");
    }
    if (!startsWith(data, JPEG_MAGIC) && !startsWith(data, PNG_MAGIC)) {
      throw unsupported("Only JPEG and PNG images are accepted");
    }

    try {
      const source = sharp(data, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS });
      const metadata = await source.metadata();
      if (metadata.format !== "jpeg" && metadata.format !== "png") {
        throw unsupported("Only JPEG and PNG images are accepted");
      }

      return await sharp(data, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize({
          width: MAX_IMAGE_DIMENSION,
          height: MAX_IMAGE_DIMENSION,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality: JPEG_QUALITY })
        .toBuffer();
    } catch (error) {
      if (error instanceof UnsupportedMediaTypeException) {
        throw error;
      }
      throw unsupported("The image could not be decoded");
    }
  }
}
