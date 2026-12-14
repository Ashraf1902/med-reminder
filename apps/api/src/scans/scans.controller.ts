import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { confirmScanSchema, type ConfirmScanInput, type Medicine, type Scan } from "@med/shared";
import { AccessTokenGuard } from "../auth/access-token.guard.js";
import { CurrentUserId } from "../auth/current-user.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { UPLOAD_THROTTLE } from "../config/rate-limit.js";
import { MAX_UPLOAD_BYTES } from "./scan-image.service.js";
import { ScansService } from "./scans.service.js";

@Controller("scans")
@UseGuards(AccessTokenGuard)
export class ScansController {
  constructor(private readonly scans: ScansService) {}

  @Post()
  @Throttle(UPLOAD_THROTTLE)
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    }),
  )
  create(
    @CurrentUserId() userId: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<Scan> {
    return this.scans.create(userId, file);
  }

  @Get(":id")
  get(@CurrentUserId() userId: string, @Param("id") id: string): Promise<Scan> {
    return this.scans.get(userId, id);
  }

  @Get(":id/image")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async image(@CurrentUserId() userId: string, @Param("id") id: string): Promise<StreamableFile> {
    const image = await this.scans.getImage(userId, id);
    // The type belongs to StreamableFile, not @Header: @Header runs before the
    // handler, so a thrown 404 would be labelled image/jpeg.
    return new StreamableFile(image, { type: "image/jpeg", length: image.length });
  }

  @Post(":id/confirm")
  confirm(
    @CurrentUserId() userId: string,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(confirmScanSchema)) body: ConfirmScanInput,
  ): Promise<Medicine> {
    return this.scans.confirm(userId, id, body);
  }
}
