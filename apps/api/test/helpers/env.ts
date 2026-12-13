/**
 * Tests must never run against a development database: this module refuses a
 * URL whose database name does not contain "test".
 */
const DEFAULT_TEST_URL = "postgresql://med:med@localhost:5432/med_test?schema=public";

export function resolveTestDatabaseUrl(): string {
  const candidate = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_URL;
  const url = new URL(candidate);
  const database = url.pathname.replace(/^\//, "");

  if (!database.includes("test")) {
    throw new Error(
      `Refusing to run tests against "${database}": the database name must contain "test".`,
    );
  }

  return candidate;
}
