import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { ErrorResponse } from "@med/shared";

interface ResponseLike {
  status(code: number): { json(body: unknown): void };
}

interface RequestLike {
  method?: string;
  url?: string;
}

const STATUS_CODES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: "BAD_REQUEST",
  [HttpStatus.UNAUTHORIZED]: "UNAUTHORIZED",
  [HttpStatus.FORBIDDEN]: "FORBIDDEN",
  [HttpStatus.NOT_FOUND]: "NOT_FOUND",
  [HttpStatus.CONFLICT]: "CONFLICT",
  [HttpStatus.PAYLOAD_TOO_LARGE]: "PAYLOAD_TOO_LARGE",
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: "UNSUPPORTED_MEDIA_TYPE",
  [HttpStatus.TOO_MANY_REQUESTS]: "TOO_MANY_REQUESTS",
  [HttpStatus.INTERNAL_SERVER_ERROR]: "INTERNAL_ERROR",
  [HttpStatus.SERVICE_UNAVAILABLE]: "UNAVAILABLE",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function prismaErrorCode(exception: unknown): string | undefined {
  if (!isRecord(exception) || typeof exception.code !== "string") {
    return undefined;
  }
  return /^P\d{4}$/.test(exception.code) ? exception.code : undefined;
}

/** Every error leaves the API as { code, message, details? }. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<ResponseLike>();
    const request = http.getRequest<RequestLike>();

    const { status, body } = this.toErrorResponse(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      // Log the class and route only: never bodies, tokens or user data.
      const name = exception instanceof Error ? exception.name : "UnknownError";
      this.logger.error(`${name} on ${request.method ?? "?"} ${request.url ?? "?"}`);
    }

    response.status(status).json(body);
  }

  private toErrorResponse(exception: unknown): { status: number; body: ErrorResponse } {
    if (exception instanceof HttpException) {
      return this.fromHttpException(exception);
    }

    switch (prismaErrorCode(exception)) {
      case "P2002":
        return {
          status: HttpStatus.CONFLICT,
          body: { code: "CONFLICT", message: "That value is already in use" },
        };
      case "P2025":
        return {
          status: HttpStatus.NOT_FOUND,
          body: { code: "NOT_FOUND", message: "Not found" },
        };
      case "P2003":
        return {
          status: HttpStatus.CONFLICT,
          body: { code: "CONFLICT", message: "Related record is missing" },
        };
      default:
        return {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          body: { code: "INTERNAL_ERROR", message: "Something went wrong" },
        };
    }
  }

  private fromHttpException(exception: HttpException): { status: number; body: ErrorResponse } {
    const status = exception.getStatus();
    const payload = exception.getResponse();
    const fallbackCode = STATUS_CODES[status] ?? "ERROR";

    if (typeof payload === "string") {
      return { status, body: { code: fallbackCode, message: payload } };
    }

    if (isRecord(payload)) {
      const message = typeof payload.message === "string" ? payload.message : exception.message;
      const code = typeof payload.code === "string" ? payload.code : fallbackCode;
      const details = payload.details;

      return {
        status,
        body: details === undefined ? { code, message } : { code, message, details },
      };
    }

    return { status, body: { code: fallbackCode, message: exception.message } };
  }
}
