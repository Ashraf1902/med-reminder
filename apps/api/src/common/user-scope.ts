import { NotFoundException } from "@nestjs/common";

/**
 * Every query that touches user-owned rows must go through a UserScope.
 * The userId comes from the verified access token, never from the request body.
 */
export class UserScope {
  constructor(readonly userId: string) {
    if (!userId) {
      throw new Error("UserScope requires an authenticated user id");
    }
  }

  /**
   * Merges the owner id into a filter. Passing `userId` in `filter` is rejected
   * at runtime so that a caller cannot widen the scope.
   */
  where<T extends Record<string, unknown>>(filter: T): T & { userId: string } {
    if ("userId" in filter) {
      throw new Error("Do not pass userId to UserScope.where; it is set by the scope");
    }
    return { ...filter, userId: this.userId };
  }

  /** Returns the row only if it belongs to this user; otherwise reports 404. */
  assertOwns(row: { userId: string } | null): void {
    if (!row || row.userId !== this.userId) {
      // 404 rather than 403: do not reveal that another user's row exists.
      throw new NotFoundException({ code: "NOT_FOUND", message: "Not found" });
    }
  }

  /** True when the row belongs to this user. */
  owns(row: { userId: string } | null): boolean {
    return Boolean(row) && row?.userId === this.userId;
  }
}
