import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { unauthorizedException, type AuthenticatedRequest } from "./access-token.guard.js";

/** Reads the user id set by AccessTokenGuard. */
export const CurrentUserId = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.userId) {
    throw unauthorizedException();
  }
  return request.userId;
});
