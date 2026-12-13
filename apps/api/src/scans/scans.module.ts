import { Module } from "@nestjs/common";
import { OcrClient } from "./ocr.client.js";
import { ScanImageService } from "./scan-image.service.js";
import { ScanImageStore } from "./scan-image.store.js";
import { ScansController } from "./scans.controller.js";
import { ScansService } from "./scans.service.js";

@Module({
  controllers: [ScansController],
  providers: [ScansService, OcrClient, ScanImageService, ScanImageStore],
  exports: [ScansService],
})
export class ScansModule {}
