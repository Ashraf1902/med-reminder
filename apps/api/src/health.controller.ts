import { Controller, Get } from "@nestjs/common";
import type { HealthResponse } from "@med/shared";

const startedAt = Date.now();

@Controller("health")
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return {
      status: "ok",
      service: "api",
      version: process.env.npm_package_version ?? "0.0.0",
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    };
  }
}
