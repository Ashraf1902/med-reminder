import { Module } from "@nestjs/common";
import { DosesModule } from "../doses/doses.module.js";
import { MedicinesController } from "./medicines.controller.js";
import { MedicinesService } from "./medicines.service.js";

@Module({
  imports: [DosesModule],
  controllers: [MedicinesController],
  providers: [MedicinesService],
})
export class MedicinesModule {}
