import AxeBuilder from "@axe-core/playwright";
import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

const API_URL = (process.env.E2E_API_URL ?? "http://localhost:4000/api/v1").replace(/\/+$/, "");

interface AuthResponse {
  tokens: { accessToken: string; refreshToken: string };
  user: { id: string; email: string };
}

interface Dose {
  id: string;
  status: "PENDING" | "TAKEN" | "MISSED";
  scheduledAt: string;
}

interface PaginatedDoses {
  items: Dose[];
  total: number;
}

const PASSWORD = "Phase6-dashboard-pass";

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

async function registerUser(
  api: APIRequestContext,
  timezone: string,
): Promise<AuthResponse & { email: string }> {
  const email = `web.e2e.${Date.now()}@example.test`;
  const response = await api.post(`${API_URL}/auth/register`, {
    data: { email, password: PASSWORD, name: "E2E Web", timezone },
  });
  expect(response.ok(), `register failed: ${response.status()}`).toBe(true);
  const body = (await response.json()) as AuthResponse;
  return { ...body, email };
}

async function listDoses(api: APIRequestContext, auth: AuthResponse) {
  const response = await api.get(`${API_URL}/doses?limit=200`, {
    headers: { Authorization: `Bearer ${auth.tokens.accessToken}` },
  });
  expect(response.ok(), `list doses failed: ${response.status()}`).toBe(true);
  return (await response.json()) as PaginatedDoses;
}

function authorise(auth: AuthResponse): { Authorization: string } {
  return { Authorization: `Bearer ${auth.tokens.accessToken}` };
}

/** Axe's WCAG A/AA rules; the Next dev-tools host is not part of the app. */
async function expectAccessible(page: Page, screen: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude("[data-nextjs-dev-tools-button]")
    .analyze();

  const summary = results.violations
    .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length} nodes)`)
    .join("; ");
  expect(summary, `${screen} accessibility violations: ${summary}`).toBe("");
}

test("web dashboard flow: manage medicines and show taken and missed doses", async ({ page }) => {
  const api = await request.newContext();

  // Pick a fixed-offset zone where it is about noon, so three times today are
  // reliably in the past or future regardless of when the test runs. IANA names
  // for fixed offsets invert the sign: Etc/GMT-11 is UTC+11.
  const offset = 12 - new Date().getUTCHours();
  const timezone =
    offset === 0 ? "Etc/GMT" : offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
  const localNow = new Date(Date.now() + offset * 3_600_000);
  const today = localNow.toISOString().slice(0, 10);
  const yesterday = new Date(localNow.getTime() - 86_400_000).toISOString().slice(0, 10);

  function clockAt(hoursFromNow: number): string {
    const date = new Date(localNow.getTime() + hoursFromNow * 3_600_000);
    return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  }

  const missedTime = clockAt(-4);
  const takenTime = clockAt(-3);
  const futureTime = clockAt(2);

  const auth = await registerUser(api, timezone);

  try {
    await test.step("signed-out visitors land on the login screen", async () => {
      await page.goto("/history");
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
      await expectAccessible(page, "login");
    });

    await test.step("login opens the overview", async () => {
      await page.getByLabel("Email").fill(auth.email);
      await page.getByLabel("Password").fill(PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        /Good (morning|afternoon|evening), E2E/,
      );
      await expect(page.getByText("Nothing scheduled today")).toBeVisible();
      await expectAccessible(page, "overview");

      // Session tokens are httpOnly cookies, never readable browser storage.
      const stored = await page.evaluate(() =>
        Object.keys(window.localStorage).filter((key) => key.startsWith("med-reminder")),
      );
      expect(stored).toEqual([]);
      const cookies = await page.context().cookies();
      expect(cookies.find((cookie) => cookie.name === "med_access")?.httpOnly).toBe(true);
      expect(cookies.find((cookie) => cookie.name === "med_refresh")?.httpOnly).toBe(true);
      expect(cookies.find((cookie) => cookie.name === "med_csrf")?.httpOnly).toBe(false);
    });

    await test.step("add a medicine and its schedule", async () => {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Medicines" })
        .click();
      await expect(page.getByRole("heading", { name: "Your medicines" })).toBeVisible();
      await expectAccessible(page, "medicines empty");
      await page
        .locator("header")
        .getByRole("button", { name: "Add medicine", exact: true })
        .click();
      await page.getByLabel("Name").fill("E2E Medicine");
      await page.getByLabel("Strength").fill("500 mg");
      await page.getByLabel("Form").fill("Tablet");
      await page.locator("form").getByRole("button", { name: "Add medicine", exact: true }).click();

      await expect(page.getByRole("heading", { name: "E2E Medicine", exact: true })).toBeVisible();
      await page.getByLabel("Times of day").fill(`${missedTime}, ${takenTime}, ${futureTime}`);
      await page.getByLabel("Dose", { exact: true }).fill("1 tablet");
      await page.getByLabel("Start date").fill(today);
      await page.getByRole("button", { name: "Save schedule" }).click();
      await expect(page.getByText("Schedule saved")).toBeVisible();
      await expectAccessible(page, "medicine detail");
    });

    await test.step("seed a missed dose through the public API", async () => {
      const doses = await listDoses(api, auth);
      const cutoff = Date.now() - 2 * 60 * 60_000;
      const past = doses.items
        .filter((dose) => new Date(dose.scheduledAt).getTime() < cutoff)
        .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
      expect(past.length, "today should have two past doses").toBeGreaterThanOrEqual(2);
      const oldest = past[0];
      if (oldest?.status === "PENDING") {
        const taken = await api.post(`${API_URL}/doses/${oldest.id}/take`, {
          headers: authorise(auth),
          data: {},
        });
        expect(taken.ok(), `take failed: ${taken.status()}`).toBe(true);
        const undone = await api.post(`${API_URL}/doses/${oldest.id}/undo`, {
          headers: authorise(auth),
          data: {},
        });
        expect(undone.ok(), `undo failed: ${undone.status()}`).toBe(true);
        expect(((await undone.json()) as Dose).status).toBe("MISSED");
      } else {
        expect(oldest?.status).toBe("MISSED");
      }
    });

    await test.step("mark today's dose taken and show the missed one", async () => {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Overview" })
        .click();
      const todayDoses = page.getByRole("region", { name: "Today's doses" });
      const missedRow = todayDoses.getByRole("listitem").filter({ hasText: missedTime });
      await expect(missedRow.getByText("Missed", { exact: true })).toBeVisible();

      const row = todayDoses.getByRole("listitem").filter({ hasText: takenTime });
      await expect(row).toBeVisible();
      await row.getByRole("button", { name: /Mark taken|Took it late/ }).click();
      await expect(row.getByText("Taken", { exact: true })).toBeVisible();
      await expect(row.getByRole("button", { name: "Undo" })).toBeVisible();
      await expect(page.getByRole("progressbar", { name: "Doses taken today" })).toHaveAttribute(
        "aria-valuenow",
        "1",
      );
    });

    await test.step("history shows taken and missed doses with working filters", async () => {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "History" })
        .click();
      await expect(page.getByRole("heading", { name: "Dose history" })).toBeVisible();
      const results = page.getByRole("region", { name: "Dose results" });
      await expect(results.getByText("E2E Medicine")).toHaveCount(3);
      await expect(results.getByText(/3 doses · 1 taken · 1 missed · 1 pending/)).toBeVisible();
      await expectAccessible(page, "history");

      await page.getByLabel("Status").selectOption("TAKEN");
      await page.getByRole("button", { name: "Apply filters" }).click();
      await expect(results.getByText(/1 dose · 1 taken · 0 missed/)).toBeVisible();
      await expect(results.getByText("E2E Medicine")).toHaveCount(1);

      await page.getByLabel("Status").selectOption("MISSED");
      await page.getByRole("button", { name: "Apply filters" }).click();
      await expect(results.getByText(/1 dose · 0 taken · 1 missed/).first()).toBeVisible();
      await expect(results.getByText("Missed", { exact: true })).toBeVisible();

      await page.getByLabel("Status").selectOption("");
      await page.getByLabel("From", { exact: true }).fill(yesterday);
      await page.getByLabel("To", { exact: true }).fill(yesterday);
      await page.getByRole("button", { name: "Apply filters" }).click();
      await expect(page.getByText("No doses match these filters")).toBeVisible();

      await page.getByRole("button", { name: "Today" }).click();
      await expect(results.getByText(/3 doses · 1 taken · 1 missed · 1 pending/)).toBeVisible();

      await page.getByLabel("Medicine").selectOption({ label: "E2E Medicine" });
      await page.getByRole("button", { name: "Apply filters" }).click();
      await expect(results.getByText("E2E Medicine")).toHaveCount(3);
    });

    await test.step("overview shows 7 and 30 day adherence", async () => {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Overview" })
        .click();
      await expect(page.getByRole("progressbar", { name: "7-day adherence" })).toHaveAttribute(
        "aria-valuenow",
        "50",
      );
      await expect(page.getByRole("progressbar", { name: "30-day adherence" })).toHaveAttribute(
        "aria-valuenow",
        "50",
      );
    });

    await test.step("settings saves the profile", async () => {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Settings" })
        .click();
      await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
      await expectAccessible(page, "settings");
      await page.getByLabel("Name").fill("E2E Web Renamed");
      await page.getByRole("button", { name: "Save profile" }).click();
      await expect(page.getByText("Your profile is up to date.")).toBeVisible();
    });

    await test.step("edit a medicine", async () => {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Medicines" })
        .click();
      await page.getByRole("link", { name: /E2E Medicine/ }).click();
      await page.getByLabel("Name").fill("E2E Medicine Edited");
      await page.getByLabel("Strength").fill("250 mg");
      await page.getByRole("button", { name: "Save details" }).click();
      await expect(page.getByText("The medicine fields are up to date.")).toBeVisible();
      await expect(page.getByRole("heading", { name: "E2E Medicine Edited" })).toBeVisible();
    });

    await test.step("delete the medicine but keep its history", async () => {
      await page.getByRole("button", { name: "Delete medicine" }).click();
      await page.getByRole("button", { name: "Delete E2E Medicine Edited forever" }).click();
      await expect(page).toHaveURL(/\/medicines$/);
      await expect(page.getByText("No medicines yet")).toBeVisible();

      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "History" })
        .click();
      const results = page.getByRole("region", { name: "Dose results" });
      await expect(results.getByText(/2 doses · 1 taken · 1 missed/).first()).toBeVisible();
      await expect(results.getByText("E2E Medicine Edited")).toHaveCount(2);
      await expect(results.getByText("Taken", { exact: true })).toBeVisible();
      await expect(results.getByText("Missed", { exact: true })).toBeVisible();
    });

    await test.step("sign out revokes the cookies and the session", async () => {
      await page.getByRole("button", { name: "Sign out" }).first().click();
      await expect(page).toHaveURL(/\/login/);

      const cookies = await page.context().cookies();
      expect(cookies.find((cookie) => cookie.name === "med_access")).toBeUndefined();
      expect(cookies.find((cookie) => cookie.name === "med_refresh")).toBeUndefined();
      expect(cookies.find((cookie) => cookie.name === "med_csrf")).toBeUndefined();

      await page.goto("/");
      await expect(page).toHaveURL(/\/login/);
    });
  } finally {
    // The account deletion cascades every test row away.
    await api.delete(`${API_URL}/me`, { headers: authorise(auth) }).catch(() => undefined);
    await api.dispose();
  }
});
