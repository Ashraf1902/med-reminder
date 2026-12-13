import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  createMedicineSchema,
  medicineListQuerySchema,
  scheduleInputSchema,
  updateMedicineSchema,
  type CreateMedicineInput,
  type Medicine,
  type MedicineListQuery,
  type PaginatedMedicines,
  type ScheduleInput,
  type UpdateMedicineInput,
} from "@med/shared";
import { AccessTokenGuard } from "../auth/access-token.guard.js";
import { CurrentUserId } from "../auth/current-user.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { MedicinesService } from "./medicines.service.js";

@Controller("medicines")
@UseGuards(AccessTokenGuard)
export class MedicinesController {
  constructor(private readonly medicines: MedicinesService) {}

  @Get()
  list(
    @CurrentUserId() userId: string,
    @Query(new ZodValidationPipe(medicineListQuerySchema)) query: MedicineListQuery,
  ): Promise<PaginatedMedicines> {
    return this.medicines.list(userId, query);
  }

  @Post()
  create(
    @CurrentUserId() userId: string,
    @Body(new ZodValidationPipe(createMedicineSchema)) body: CreateMedicineInput,
  ): Promise<Medicine> {
    return this.medicines.create(userId, body);
  }

  @Get(":id")
  get(@CurrentUserId() userId: string, @Param("id") id: string): Promise<Medicine> {
    return this.medicines.get(userId, id);
  }

  @Patch(":id")
  update(
    @CurrentUserId() userId: string,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(updateMedicineSchema)) body: UpdateMedicineInput,
  ): Promise<Medicine> {
    return this.medicines.update(userId, id, body);
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@CurrentUserId() userId: string, @Param("id") id: string): Promise<void> {
    await this.medicines.remove(userId, id);
  }

  @Put(":id/schedule")
  setSchedule(
    @CurrentUserId() userId: string,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(scheduleInputSchema)) body: ScheduleInput,
  ): Promise<Medicine> {
    return this.medicines.setSchedule(userId, id, body);
  }
}
