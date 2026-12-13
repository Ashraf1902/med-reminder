import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { adherenceQuerySchema, type AdherenceQuery, type AdherenceStats } from "@med/shared";
import { AccessTokenGuard } from "../auth/access-token.guard.js";
import { CurrentUserId } from "../auth/current-user.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { StatsService } from "./stats.service.js";

@Controller("stats")
@UseGuards(AccessTokenGuard)
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get("adherence")
  adherence(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(adherenceQuerySchema)) query: AdherenceQuery,
  ): Promise<AdherenceStats> {
    return this.stats.adherence(userId, query);
  }
}
