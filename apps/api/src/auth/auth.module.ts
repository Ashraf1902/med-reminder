import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { WebAuthController } from "./web-auth.controller.js";

@Module({
  controllers: [AuthController, WebAuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
