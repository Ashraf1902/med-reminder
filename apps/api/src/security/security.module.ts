import { Global, Module } from "@nestjs/common";
import { AccessTokenGuard } from "../auth/access-token.guard.js";
import { PasswordService } from "../auth/password.service.js";
import { SessionCookieService } from "../auth/session-cookie.service.js";
import { TokenService } from "../auth/token.service.js";
import { CsrfGuard } from "../common/csrf.guard.js";
import { TelemetryService } from "../common/telemetry.service.js";

/** Cross-cutting security providers shared by every feature module. */
@Global()
@Module({
  providers: [
    PasswordService,
    TokenService,
    AccessTokenGuard,
    SessionCookieService,
    CsrfGuard,
    TelemetryService,
  ],
  exports: [
    PasswordService,
    TokenService,
    AccessTokenGuard,
    SessionCookieService,
    CsrfGuard,
    TelemetryService,
  ],
})
export class SecurityModule {}
