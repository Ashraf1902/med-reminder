import "reflect-metadata";
import { config } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { API_PREFIX } from "@med/shared";
import { AppModule } from "./app.module.js";
import { ApiExceptionFilter } from "./common/api-exception.filter.js";
import { CORS_METHODS } from "./config/cors.js";
import { ENV, type Env } from "./config/env.js";

// Local development only. Production gets its variables from the process environment.
config({ path: "../../.env", quiet: true });

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const env = app.get<Env>(ENV);

  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ""));
  app.useGlobalFilters(new ApiExceptionFilter());
  // The web app is a different origin; only the configured origin may call the API.
  app.enableCors({
    origin: env.WEB_ORIGIN,
    methods: [...CORS_METHODS],
    allowedHeaders: ["Authorization", "Content-Type"],
    credentials: true,
    maxAge: 600,
  });
  app.enableShutdownHooks();

  await app.listen(env.API_PORT, "0.0.0.0");
}

void bootstrap();
