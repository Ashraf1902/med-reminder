import { API_PREFIX, type AuthResponse, type RegisterInput } from "@med/shared";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../src/app.module.js";
import { ApiExceptionFilter } from "../../src/common/api-exception.filter.js";
import { CORS_METHODS } from "../../src/config/cors.js";
import { PrismaService } from "../../src/prisma/prisma.service.js";

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  close(): Promise<void>;
}

export async function createTestApp(): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });

  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ""));
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableCors({ origin: "http://localhost:3000", methods: [...CORS_METHODS] });
  await app.init();

  return {
    app,
    prisma: app.get(PrismaService),
    async close() {
      await app.close();
    },
  };
}

/** Removes every row; cascades handle child tables. */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "User" CASCADE');
}

export async function registerUser(
  app: INestApplication,
  overrides: Partial<RegisterInput> = {},
): Promise<AuthResponse> {
  const body: RegisterInput = {
    email: overrides.email ?? `user-${crypto.randomUUID()}@example.com`,
    password: overrides.password ?? "a-long-password",
    name: overrides.name ?? "Sample User",
    timezone: overrides.timezone ?? "Africa/Cairo",
  };

  const response = await request(app.getHttpServer())
    .post(`${API_PREFIX}/auth/register`)
    .send(body)
    .expect(201);

  return response.body as AuthResponse;
}

export function bearer(token: string): string {
  return `Bearer ${token}`;
}
