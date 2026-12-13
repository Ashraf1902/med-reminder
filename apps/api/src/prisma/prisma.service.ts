import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { ENV, type Env } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
  }

  /**
   * Connects lazily on the first query so that `GET /health` keeps answering
   * while the database is down. Readiness checks belong to `/ready` (Phase 7).
   */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
