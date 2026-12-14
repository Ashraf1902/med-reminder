# Med Reminder

Smart medication recognition and reminders. Photograph a medicine box or prescription, check the
text the app read, set a schedule and record doses as taken. A web dashboard shows taken and missed
doses.

> Check the box or ask your pharmacist. This app can make mistakes.

This repository follows [`PLAN.md`](./PLAN.md) as the source of truth for scope, architecture and
phases, and [`AGENTS.md`](./AGENTS.md) for working rules. Read `docs/progress.md` before starting a
session.

## Status

Phase 7 (hardening) is complete. The dashboard no longer sees session tokens: browsers use
`httpOnly` cookies with a double-submit CSRF token, and the mobile bearer API is unchanged. Rate
limits cover auth and uploads, every response carries a request id, server errors are scrubbed
before logging or telemetry, `/health/ready` checks the database, Helmet and Next send security
headers, and the Playwright flow runs an axe WCAG A/AA scan on every screen. Deployment, backups and
EAS builds are Phase 8.

Phases 0–6 remain as before: accounts, medicine CRUD, schedules, dose generation with DST handling,
the missed-dose job and adherence stats, the private OCR service, the Expo app with
scan/review/schedule, local reminders, History and the offline take queue, and the Next dashboard
whose Playwright flow covers R9 (manage medicines) and R10 (taken and missed doses). A physical
phone was not available; see the mobile section for what was and was not exercised.

| Phase | State |
|---|---|
| 0 Setup | Done |
| 1 Data and auth | Done |
| 2 Medicines and schedules | Done |
| 3 OCR | Done |
| 4 Mobile core | Done (phone gate open) |
| 5 Reminders | Done in code (device gate open) |
| 6 Web | Done (Playwright R9/R10 pass) |
| 7 Hardening | Done (deployment and backups tracked in Phase 8) |
| 8 Release | Not started |

## Requirements

- Node.js 22.13 or newer (`.nvmrc` pins 22). `pnpm` 10.34.10 via Corepack: `corepack enable pnpm`.
- Python 3.11 or newer for `services/ocr`.
- Docker for the local PostgreSQL container (or any PostgreSQL 18 instance and a `DATABASE_URL`).
- Android Studio / Xcode or the Expo Go app for the mobile app.

## Quick start

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Local environment files
cp .env.example .env
cp apps/web/.env.example apps/web/.env.local
cp apps/mobile/.env.example apps/mobile/.env

# 3. PostgreSQL (needs Docker)
cp infra/.env.example infra/.env
docker compose -f infra/docker-compose.yml up -d

# 4. Apply migrations
pnpm --filter @med/api prisma:deploy

# 5. OCR service (needed for scanning; manual entry works without it)
cd services/ocr
py -3.13 -m venv .venv
.venv\Scripts\activate            # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000

# 6. Run, from the repo root in another terminal
pnpm dev          # API on :4000 and web on :3000
pnpm dev:mobile   # Expo dev server on :8081

# 7. Verify everything the way CI does
pnpm verify

# 8. Browser flow for the dashboard (R9, R10). The config starts the API and
#    Next dev servers when they are not already running.
pnpm --filter @med/web test:e2e:install   # first run only
pnpm test:e2e
```

`pnpm test:e2e` expects PostgreSQL and the root `.env`. It uses the API URL from
`E2E_API_URL` (default `http://localhost:4000/api/v1`) and the web URL from `E2E_WEB_URL`
(default `http://localhost:3000`). The test registers a throwaway account and deletes it at the
end. In CI both servers are started and stopped by Playwright; locally an already running server is
reused.

`docker compose` creates two databases on the first start: `med` (development) and `med_test`
(tests). The API tests refuse to run against a database whose name does not contain `test`.

### Auth API

| Method and path | Body | Response |
|---|---|---|
| `POST /api/v1/auth/register` | `email, password, name, timezone` | `201` `{ user, tokens }` |
| `POST /api/v1/auth/login` | `email, password` | `200` `{ user, tokens }` |
| `POST /api/v1/auth/refresh` | `refreshToken` | `200` `{ user, tokens }`, rotates the token |
| `POST /api/v1/auth/logout` | `refreshToken` | `204` |
| `POST /api/v1/auth/web/login` | `email, password` + browser `Origin` | `200` `{ user }`, sets cookies |
| `POST /api/v1/auth/web/refresh` | refresh cookie + `X-CSRF-Token` | `200` `{ user }`, rotates cookies |
| `POST /api/v1/auth/web/logout` | refresh cookie + `X-CSRF-Token` | `204`, revokes the token and clears cookies |
| `GET /api/v1/me` | — | `200` `{ id, email, name, timezone, createdAt }` |
| `PATCH /api/v1/me` | `name?, timezone?, currentPassword?, newPassword?` | `200` user |
| `DELETE /api/v1/me` | — | `204`, deletes the account and all its data |

`tokens` is `{ accessToken, refreshToken, tokenType: "Bearer", expiresIn }`. Access tokens are
short-lived HS256 JWTs; refresh tokens are opaque, stored only as SHA-256 hashes, and rotated on
every refresh. Replaying a rotated token revokes every session for that user.

The mobile app and the curl examples use that bearer contract. The dashboard uses the `/auth/web/*`
routes instead: `med_access` (httpOnly, path `/api/v1`, 15 minutes), `med_refresh` (httpOnly, path
`/api/v1/auth`, 30 days) and `med_csrf` (readable, path `/`, echoed in `X-CSRF-Token`). Cookies are
`SameSite=Lax` and marked `Secure` when `NODE_ENV=production`. Any unsafe cookie-authenticated
request must send a matching `X-CSRF-Token` **and** an `Origin` from `WEB_ORIGIN`; a mismatch is
`403 CSRF_FAILED` or `403 ORIGIN_NOT_ALLOWED`. No token is readable from page JavaScript, so an
injected script cannot exfiltrate the refresh token. Serve the production API under the same site
as the dashboard (for example `https://app.example.com/api/v1`) so the cookies remain first-party.

Rate limits are per client and minute: 300 requests overall, 10 on auth routes and 12 on
`POST /scans`. `RATE_LIMIT_ENABLED=false` exists for automated tests only; the e2e suite has a
dedicated test that turns the limiter on and expects `429`.

Every response includes `X-Request-Id`; a well-formed caller value (8–64 safe characters) is kept,
otherwise a UUID is generated. Error bodies repeat it as `requestId`. All API responses are
`Cache-Control: no-store`, so authenticated JSON cannot be reused by a shared cache or the back
button after sign-out. Production request logs are
one JSON line with the method, path, status, duration and request id, never query strings, bodies or
medical data. Server errors are reported with only the route, status, error class/code and request
id; an optional `ERROR_TRACKING_URL` receives that scrubbed event, never an exception message.

```bash
curl -X POST http://localhost:4000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"a-long-password","name":"You","timezone":"Africa/Cairo"}'

curl http://localhost:4000/api/v1/me -H "Authorization: Bearer <accessToken>"
```

### Medicines, schedules, doses and stats

All routes need `Authorization: Bearer <accessToken>` and only address the authenticated user's
rows; another user's id returns `404`.

| Method and path | Body | Purpose |
|---|---|---|
| `GET /api/v1/medicines?limit&offset` | — | Paginated list with each medicine's current schedule |
| `POST /api/v1/medicines` | `name, strength?, form?, notes?` | Manual entry |
| `GET /api/v1/medicines/:id` | — | One medicine |
| `PATCH /api/v1/medicines/:id` | any of the fields above plus `active` | Update |
| `DELETE /api/v1/medicines/:id` | — | Soft delete; future pending doses are removed, history stays |
| `PUT /api/v1/medicines/:id/schedule` | `timesOfDay, daysOfWeek, startDate, endDate?, doseText` | Create or replace the schedule |
| `GET /api/v1/doses?from&to&status&medicineId&limit&offset` | — | History, newest first, optionally one medicine |
| `POST /api/v1/doses/:id/take` | `takenAt?` | Record a dose; idempotent |
| `POST /api/v1/doses/:id/undo` | — | Back to pending, or missed if the grace period passed |
| `GET /api/v1/stats/adherence?from&to` | — | Taken, missed, pending counts and adherence percent |

`timesOfDay` are local `HH:mm` values in the account's time zone. `daysOfWeek` are ISO weekdays
(1 = Monday); an empty list means every day. `startDate` and `endDate` are `YYYY-MM-DD`. Setting a
schedule generates the next 14 local days of doses; a cron job extends them daily at minute 10.
Pending doses become missed two hours after their time (`DOSE_MISS_GRACE_MINUTES`). Schedule times
are converted per date, so DST changes keep the local wall-clock time.

```bash
curl -X POST http://localhost:4000/api/v1/medicines \
  -H "Authorization: Bearer <accessToken>" -H "Content-Type: application/json" \
  -d '{"name":"Amoxicillin","strength":"500 mg","form":"capsule"}'

curl -X PUT http://localhost:4000/api/v1/medicines/<medicineId>/schedule \
  -H "Authorization: Bearer <accessToken>" -H "Content-Type: application/json" \
  -d '{"timesOfDay":["08:00","20:00"],"daysOfWeek":[],"startDate":"2026-12-13","doseText":"1 capsule"}'
```

### Scans and OCR

Scanning is a two-step flow. Uploading a photo never creates a medicine:

| Method and path | Body | Purpose |
|---|---|---|
| `POST /api/v1/scans` | multipart field `file` | Validate, store and OCR a JPEG/PNG (max 8 MB) |
| `GET /api/v1/scans/:id` | — | Raw OCR text, suggested fields and confidence |
| `GET /api/v1/scans/:id/image` | — | The normalised JPEG, for showing next to the fields |
| `POST /api/v1/scans/:id/confirm` | `name, strength?, form?, notes?, candidateIndex?` | Create the medicine from the user-checked fields |

```bash
curl -X POST http://localhost:4000/api/v1/scans \
  -H "Authorization: Bearer <accessToken>" \
  -F "file=@box.jpg"

curl -X POST http://localhost:4000/api/v1/scans/<scanId>/confirm \
  -H "Authorization: Bearer <accessToken>" -H "Content-Type: application/json" \
  -d '{"name":"Amoxicillin","strength":"500 mg","form":"capsule"}'
```

The API checks the real file type from its bytes, rejects anything that is not a decodable JPEG or
PNG, applies EXIF rotation and re-encodes the image so metadata is dropped. The private photo is
stored under `SCAN_STORAGE_DIR`, served only to its owner at `GET /scans/:id/image`, deleted once
every candidate is confirmed, and unconfirmed scans are deleted after `SCAN_TTL_HOURS` (default 24).
OCR text and photos are never logged.

One photo can contain several medicines. The response lists up to five candidates; pass
`candidateIndex` to confirm one at a time (it is implied when there is only one). Each index can be
confirmed once, and the photo stays until the last suggestion is done.

If OCR is down, times out or returns an invalid payload, the scan comes back `FAILED` with no
candidates; the user can still type the fields and confirm. A scan can only be confirmed by its
owner. The extracted fields are a draft, never a saved medicine by themselves.

The OCR service is FastAPI + PaddleOCR, runs on the private network and exposes `/health`, `/ready`
and `POST /ocr`. It reads printed English text only; Arabic is a later stretch goal.

### Mobile app

The Expo Router app in `apps/mobile` covers the mobile requirements:

- **Auth** — register and sign in. Tokens live in the OS keychain (SecureStore) on a phone and in
  `localStorage` on web. The session paints from the stored user and is checked with `GET /me`;
  refresh is single-flight, rotates the refresh token, and a rejected refresh ends the session and
  returns to sign-in.
- **Today** — doses for the account's local day, take/undo, progress and an empty state that links
  to scan or manual entry.
- **Scan** — camera on a phone or photo library on web. The photo uploads to `POST /scans`; nothing
  is saved from OCR without the review step.
- **Review** — the private photo, raw OCR text, suggested name/strength/form, editable fields, the
  explicit "I checked these fields" box, review of several candidates, and the OCR failure path.
- **Schedule** — one schedule per medicine: up to six local times, ISO weekdays, start and optional
  end date, and dose text. Dates are typed (`YYYY-MM-DD`) instead of adding another picker
  dependency.
- **Medicines** — list, detail, edit schedule, activate/deactivate, delete and manual entry.
- **History** — 7- or 30-day range and All/Taken/Missed/Pending filters, grouped by account-local day;
  a take that is still queued shows "Waiting to sync".
- **Reminders** — local phone notifications for the nearest 60 upcoming dose times, merged when two
  doses fall in the same minute. Bodies hide the medicine name unless Settings opts in; the actions
  are Taken and Open. Permission denial and Android exact-alarm denial both show a warning with a
  shortcut to the system setting. The queue refills on app open, after a dose change and after a
  sync.
- **Offline** — a Taken tap without a connection is stored in SQLite with the tap time and replayed
  on the next connection. A synced take overrides a MISSED dose on the server. The web preview uses
  `localStorage` for the same queue.
- **Settings** — profile and IANA time zone, reminder status and counts, lock-screen name switch
  (off by default), sync state, privacy notes and sign out.

Local reminders are scheduled by the phone app; the web preview cannot show them. The nearest 60
dose times are kept (iOS allows 64 pending requests), and doses in the same minute share one
notification. Opening the app, changing a schedule or syncing refills the queue. On Android 12+ the
app declares `SCHEDULE_EXACT_ALARM`, asks for exact-alarm access and warns when it is denied;
delivery falls back to best-effort without it. Reminder text hides the medicine name unless the
Settings switch is on.

The API URL comes from `EXPO_PUBLIC_API_URL` (copy `apps/mobile/.env.example`). `localhost` there
means the device: use the computer's LAN address for a real phone, and `10.0.2.2` for the Android
emulator. Start it with `pnpm dev:mobile`, then press `w` for the web target.

```bash
pnpm dev:mobile
pnpm --filter @med/mobile export:web   # static web build in apps/mobile/dist
```

Every API response is validated with the shared Zod schemas. The scan photo is not a public URL: the
app fetches it with the access token and renders an object URL on web or a cached file on a phone.
No token is ever put in a URL or a log.

**Verified:** typecheck, lint, unit tests and the web, Android and iOS exports; a full flow in Expo
web against the real API and PaddleOCR (register → upload → review/edit/confirm → schedule → Today
take/undo → list → profile → sign-out/sign-in), a forced session-expiry redirect, the History filters,
and the offline queue (stop the API → Mark taken → card says "Waiting to sync" → offline undo → Mark
taken again → restart the API → Sync now replays the original tap time and stores TAKEN). The
in-app browser cannot drive the operating system's file chooser, so the upload used the same
`POST /scans` endpoint from the API while the review UI ran in the app. Expo web cannot schedule
notifications; Settings says so instead of faking it.

**Not verified:** a physical Android or iOS phone. Camera, SecureStore, notification delivery, the
Taken/Open actions, the iOS queue cap, Android exact alarms and section 7's reboot/battery-saver/
timezone tests all need hardware. Phase 4's "works on a real phone" gate and Phase 5's device gate
therefore stay open even though the bundles, types and client tests pass. See `docs/progress.md`.

### Web dashboard

`apps/web` is the Next.js dashboard for the same account and API. It does not duplicate medical
logic: every response is validated with the shared Zod schemas, and the account's IANA time zone
owns every date range and clock label, exactly as on the phone.

- **Login** — email and password, inline validation, a clear network/server error, and a redirect to
  the dashboard after sign-in. A signed-out visit to any dashboard route returns to `/login`.
- **Overview** — today's doses with take/undo, today's progress, and adherence for the last 7 and 30
  days. Adherence is taken ÷ (taken + missed); pending doses are excluded. Empty, loading, error and
  stale-data offline states are explicit.
- **Medicines** — list, add, open, edit the fields, replace the schedule (up to six local times, ISO
  weekdays, start/end date and dose text) and delete. Deleting keeps taken and missed history and
  removes only future pending doses, matching the API.
- **History** — date range, medicine and status filters, day-grouped rows with taken times, and
  totals. The API now accepts `medicineId` on `GET /doses`; the index is unchanged because the
  existing `(userId, scheduledAt)` index still serves the scoped query.
- **Settings** — profile name and time zone, password change (which signs out every session),
  reminder expectations, and account deletion with an email confirmation. Reminders are delivered
  by the phone app; the dashboard says so and does not pretend to notify.
- **States and access** — skip link, landmark navigation, labelled inputs, `aria-current`, status
  pills that pair colour with text, progress bars with `aria-valuenow`, visible focus outlines,
  `role="alert"` errors, a global offline banner, and reduced-motion-safe transitions.

The browser session lives in the httpOnly cookies described under **Auth API**. The client calls
`/auth/web/login` with `credentials: "include"`, retries one 401 after a single-flight
`/auth/web/refresh`, and echoes the readable CSRF cookie in `X-CSRF-Token` for every mutation. A
rejected refresh clears the React Query cache and returns to `/login`; a transport failure shows a
"cannot reach the server" state with a retry button instead of silently signing the user out. CORS
accepts a comma-separated `WEB_ORIGIN`, so the dashboard on `:3000` and the Expo web preview on
`:3111` can share one API.

Next sends `X-Content-Type-Options`, `X-Frame-Options: DENY`, a referrer policy, a restrictive
`Permissions-Policy`, COOP and (in production) HSTS. The dev-tools indicator is disabled so it
cannot pollute the accessibility tree.

**Verified (Playwright, Chromium):** signed-out redirect → login → add a medicine → schedule three
times (two past, one future in a fixed-offset account zone) → mark the current dose taken → turn an
older pending dose into MISSED through the public take/undo API → History shows taken and missed
with status, medicine and date filters → Overview reports 50% for 7 and 30 days → Settings saves
the profile → edit the medicine → delete it → its history remains. The session check confirms the
access and refresh cookies are httpOnly, the CSRF cookie is not, and no `med-reminder` session stays
in `localStorage`. An axe scan (WCAG 2.0/2.1 A and AA tags) runs on the login, overview, medicines,
medicine detail, history and settings screens with zero violations. The test creates a unique
account and deletes it at the end. `pnpm test:e2e`; see `apps/web/e2e/dashboard.spec.ts`.

**Not verified:** real browsers other than Chromium, screen-reader output, a production HTTPS
deployment, and the cookie flow through a reverse proxy. Phase 8 covers deployment and the HTTPS
proxy.

### Evaluation

`docs/ocr-evaluation.md` reports name and strength accuracy on 30 made-up prescriptions rendered
locally with blur, glare, tilt, low light and JPEG noise. Re-run it with:

```bash
cd services/ocr
.venv\Scripts\python.exe -m evaluation.run --report ../../docs/ocr-evaluation.md
```

Health checks:

- API liveness: <http://localhost:4000/api/v1/health> (answers even while PostgreSQL is down)
- API readiness: <http://localhost:4000/api/v1/health/ready> (database round-trip; `503` when unavailable)
- OCR (after starting `services/ocr`): <http://localhost:8000/health>
- Web: <http://localhost:3000>
- Expo web: <http://localhost:8081> (press `w` after `pnpm dev:mobile`)

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install all workspaces (lockfile is committed) |
| `pnpm dev` | Run API and web together |
| `pnpm dev:api` / `pnpm dev:web` / `pnpm dev:mobile` | Run one app |
| `pnpm lint` | ESLint over the repo |
| `pnpm typecheck` | `tsc --noEmit` in every workspace |
| `pnpm test` | Vitest in every workspace |
| `pnpm test:e2e` | Playwright dashboard flow; starts or reuses API and web |
| `pnpm --filter @med/web test:e2e:install` | Download the Chromium browser for Playwright |
| `pnpm build` | Build every workspace in dependency order |
| `pnpm format` / `pnpm format:check` | Prettier write / check |
| `pnpm audit --prod --audit-level high` | Fail on high/critical production dependency advisories |
| `pnpm verify` | lint + typecheck + test + build (what CI runs) |
| `py -3.13 -m pytest -q` in `services/ocr` | OCR service tests |
| `.venv\Scripts\python.exe -m evaluation.run` in `services/ocr` | Rebuild the OCR accuracy report |

## Layout

```
apps/api        NestJS REST API (/api/v1)
apps/web        Next.js dashboard + Playwright flow
apps/mobile     Expo app (Expo Router)
packages/shared Zod schemas, shared types, API client (Phase 1+)
services/ocr    FastAPI + PaddleOCR service
infra/          Local compose files and reverse proxy (Phase 8)
docs/           Progress, architecture, OCR evaluation, test report
```

## Data and safety rules

- Every database query is scoped to the logged-in user.
- A medicine is created from a scan only after explicit user confirmation.
- Schedules and doses are typed by the user; the app never guesses them.
- No real patient data in code, tests, seeds, screenshots or demos.
- OCR text, medicine names, passwords and tokens are never logged.
- Lock-screen reminders hide the medicine name unless the user opts in.
- Offline dose actions keep only the dose id and tap time on the device.
- Photos are deleted after confirmation, and unconfirmed scans after 24 hours.

## Troubleshooting

- **`pnpm: command not found`** — run `corepack enable pnpm`, or `npm install -g pnpm@10.34.10`.
- **Port already in use** — set `API_PORT` in `.env`, or stop the other process.
- **Playwright cannot reach the API** — set `E2E_API_URL` to the running API (for example
  `http://localhost:4111/api/v1`) or start it with `pnpm dev:api`; the dashboard must allow the web
  origin in `WEB_ORIGIN`.
- **Expo cannot resolve `@med/shared`** — run `pnpm install` from the repo root; the workspace
  package is linked through pnpm, not copied.
- **PaddleOCR fails with `ConvertPirAttribute2RuntimeAttribute not support`** — a PaddlePaddle
  3.3.x CPU/oneDNN regression (Paddle issues #77340 and #79749). `app/engine.py` already passes
  `enable_mkldnn=False`; if you change that, pin `paddlepaddle==3.2.2` instead.
- **Scan returns `FAILED` with no fields** — check `OCR_SERVICE_URL` and that the OCR service is
  running; the app should offer manual entry rather than block the user.
