import type { LoggerService } from "@nestjs/common";

type Level = "info" | "error" | "warn" | "debug" | "verbose";

function messageText(message: unknown): string {
  if (typeof message === "string") {
    return message;
  }
  if (message instanceof Error) {
    return message.name;
  }
  return String(message);
}

/**
 * Nest logger that emits one JSON object per line in production and readable
 * text elsewhere. Callers only pass fixed strings and correlation ids, never
 * request bodies or medical data.
 */
export class StructuredLogger implements LoggerService {
  constructor(private readonly json: boolean) {}

  log(message: unknown, ...optional: unknown[]): void {
    this.write("info", message, optional);
  }

  error(message: unknown, ...optional: unknown[]): void {
    this.write("error", message, optional);
  }

  warn(message: unknown, ...optional: unknown[]): void {
    this.write("warn", message, optional);
  }

  debug(message: unknown, ...optional: unknown[]): void {
    this.write("debug", message, optional);
  }

  verbose(message: unknown, ...optional: unknown[]): void {
    this.write("verbose", message, optional);
  }

  private write(level: Level, message: unknown, optional: unknown[]): void {
    // Nest passes an error stack as the second argument to error(). A stack is
    // multi-line and can embed request values, so only short single-line
    // strings are treated as the logger context.
    const context =
      optional.findLast(
        (value) => typeof value === "string" && value.length <= 64 && !value.includes("\n"),
      ) ?? "App";
    const text = messageText(message);

    if (this.json) {
      // Nest passes the stack as the second argument to error(). It is omitted:
      // stack frames can embed request values and are not needed in production.
      process.stdout.write(
        `${JSON.stringify({ time: new Date().toISOString(), level, context, message: text })}\n`,
      );
      return;
    }

    const line = `${level.toUpperCase()} [${context}] ${text}`;
    if (level === "error") {
      console.error(line);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      console.log(line);
    }
  }
}
