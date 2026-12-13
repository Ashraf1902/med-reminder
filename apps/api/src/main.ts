import "reflect-metadata";
import { config } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { API_PREFIX } from "@med/shared";
import { AppModule } from "./app.module.js";
import { loadEnv } from "./config/env.js";

// Local development only. Production gets its variables from the process environment.
config({ path: "../../.env", quiet: true });

async function bootstrap(): Promise<void> {
  const env = loadEnv(process.env);
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ""));
  app.enableShutdownHooks();

  // Single error shape ({ code, message, details? }) arrives in Phase 1 with the exception filter.
  await app.listen(env.API_PORT, "0.0.0.0");
}

void bootstrap();
