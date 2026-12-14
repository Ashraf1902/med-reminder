import "reflect-metadata";
import { config } from "dotenv";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { configureApp } from "./app.setup.js";
import { ENV, type Env } from "./config/env.js";

// Local development only. Production gets its variables from the process environment.
config({ path: "../../.env", quiet: true });

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const env = app.get<Env>(ENV);

  configureApp(app, { logRequests: true });

  await app.listen(env.API_PORT, "0.0.0.0");
}

void bootstrap();
