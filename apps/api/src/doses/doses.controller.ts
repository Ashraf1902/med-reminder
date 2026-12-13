import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import {
  doseListQuerySchema,
  takeDoseSchema,
  type Dose,
  type DoseListQuery,
  type PaginatedDoses,
  type TakeDoseInput,
} from "@med/shared";
import { Inject } from "@nestjs/common";
import { AccessTokenGuard } from "../auth/access-token.guard.js";
import { CurrentUserId } from "../auth/current-user.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { ENV, type Env } from "../config/env.js";
import { DosesService } from "./doses.service.js";

@Controller("doses")
@UseGuards(AccessTokenGuard)
export class DosesController {
  constructor(
    private readonly doses: DosesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  list(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(doseListQuerySchema)) query: DoseListQuery,
  ): Promise<PaginatedDoses> {
    return this.doses.list(userId, query);
  }

  @Post(":id/take")
  @HttpCode(200)
  take(
    @CurrentUserId() userId: string,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(takeDoseSchema)) body: TakeDoseInput,
  ): Promise<Dose> {
    return this.doses.take(userId, id, body);
  }

  @Post(":id/undo")
  @HttpCode(200)
  undo(@CurrentUserId() userId: string, @Param("id") id: string): Promise<Dose> {
    return this.doses.undo(userId, id, this.env.DOSE_MISS_GRACE_MINUTES);
  }
}
