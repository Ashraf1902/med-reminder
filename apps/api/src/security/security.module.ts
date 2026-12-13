import { Global, Module } from "@nestjs/common";
import { AccessTokenGuard } from "../auth/access-token.guard.js";
import { PasswordService } from "../auth/password.service.js";
import { TokenService } from "../auth/token.service.js";

/** Cross-cutting security providers shared by every feature module. */
@Global()
@Module({
  providers: [PasswordService, TokenService, AccessTokenGuard],
  exports: [PasswordService, TokenService, AccessTokenGuard],
})
export class SecurityModule {}
