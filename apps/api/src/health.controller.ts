import { Controller, Get, Header, Res } from "@nestjs/common";
import type { HealthResponse, ReadinessResponse } from "@med/shared";
import type { Response } from "express";
import { PrismaService } from "./prisma/prisma.service.js";

const startedAt = Date.now();
const version = process.env.npm_package_version ?? "0.0.0";

function base(): Omit<HealthResponse, "status"> {
  return {
    service: "api",
    version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
  };
}

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness: answers even while the database is down. */
  @Get()
  getHealth(): HealthResponse {
    return { status: "ok", ...base() };
  }

  /** Readiness: one cheap round-trip, then 200 or 503 for the load balancer. */
  @Get("ready")
  @Header("Cache-Control", "no-store")
  async getReadiness(@Res({ passthrough: true }) response: Response): Promise<ReadinessResponse> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: "ok", ...base() };
    } catch {
      response.status(503);
      return { status: "unavailable", ...base() };
    }
  }
}
