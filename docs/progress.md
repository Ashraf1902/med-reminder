# Progress

Updated: 2026-12-14 (Phase 7)

## Done

### Phase 0 — setup

- pnpm workspace monorepo (`apps/*`, `packages/*`), Node 22, TypeScript 6.0.3 (the version Expo SDK 58
  uses; `typescript-eslint` 8.x does not support TypeScript 7 yet), strict config.
- Root Prettier and ESLint 10 flat config. `@typescript-eslint/no-explicit-any` is an error.
- `packages/shared`, `apps/api` (NestJS 12), `apps/web` (Next.js 16.5), `apps/mobile` (Expo SDK 58 +
  Expo Router), `services/ocr` (FastAPI).
- `infra/docker-compose.yml` (PostgreSQL 18), `.github/workflows/ci.yml`, `.env.example` files,
  README, `docs/progress.md`.

### Phase 1 — data and auth

- Prisma 7 `schema.prisma` covering every model in `PLAN.md` section 4: `User`, `RefreshToken`,
  `Scan`, `Medicine`, `Schedule`, `DoseEvent`, with enums, indexes, cascading foreign keys and
  `timestamptz(3)` columns. Initial migration committed under
  `apps/api/prisma/migrations/20261213070000_init`.
- `prisma.config.ts` loads the repo-root `.env` for local commands; runtime uses
  `@prisma/adapter-pg` with the connection string from the validated environment. The generated
  client lives in `apps/api/src/generated/prisma` and is gitignored.
- Auth endpoints: `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`.
  - Passwords hashed with argon2id (19 MiB, 2 iterations, 1 lane). Unknown emails still pay the
    cost of a verify so login timing does not reveal account existence.
  - Access tokens: HS256 JWTs, 15 minutes by default (`jose`), issuer and audience checked.
  - Refresh tokens: 32 random bytes, stored only as SHA-256 hashes, rotated on every refresh.
    Replaying a rotated token revokes every session for that user.
  - Logout is idempotent and only revokes the presented token.
- Profile endpoints: `GET /me`, `PATCH /me` (name, time zone, password change), `DELETE /me`.
  Changing the password revokes all refresh tokens; deleting the account cascades to every row.
- `UserScope` helper: merges the authenticated user id into every filter and throws instead of
  widening the scope; `assertOwns` reports another user's row as 404, not 403.
- Zod schemas in `packages/shared` for register, login, refresh, logout, profile update, public
  user, tokens and the access-token payload. A Nest pipe validates bodies and returns
  `{ code, message, details }`.
- One exception filter for the whole API, including Prisma error mapping. Server errors log only the
  error class and route, never bodies, tokens or medical data.
- Strict CORS allow-list from `WEB_ORIGIN`.
- Integration tests run against a real PostgreSQL database through HTTP (supertest) plus a direct
  database check of scoped queries. The suite refuses any database whose name does not contain
  `test`, applies committed migrations in a global setup, and truncates between files.
- CI runs PostgreSQL 18 as a service and the full suite against it.

### Phase 2 — medicines, schedules, doses and stats

- `packages/shared/src/medicine.ts` holds the medicine, schedule, dose, pagination and adherence
  schemas, plus `isoDateSchema`, `timeOfDaySchema` and `doseStatusSchema`. Tests cover trimming,
  empty updates, duplicate times, impossible dates, reversed ranges and limits.
- `apps/api/src/medicines`: create/list/get/update/soft-delete medicines and
  `PUT /medicines/:id/schedule`. A medicine has at most one live schedule; setting it again replaces
  the times, discards only future PENDING doses and keeps history.
- `apps/api/src/doses`: history with `from`, `to`, `status` and pagination; idempotent
  `POST /doses/:id/take` (a synced `takenAt` wins) and `POST /doses/:id/undo` (PENDING in the grace
  window, MISSED after it).
- `DoseGenerationService` fills 14 local days from the account's time zone. Times are converted per
  calendar date with `@js-temporal/polyfill`, so DST changes keep the wall-clock time, and
  `skipDuplicates` plus `@@unique([scheduleId, scheduledAt])` make repeated runs harmless.
- `MissedDoseService` turns PENDING into MISSED after `DOSE_MISS_GRACE_MINUTES` (default 120).
  `JobsModule` runs generation at minute 10 every hour and the missed check every 10 minutes; both
  skip in `NODE_ENV=test` so tests stay deterministic.
- `GET /stats/adherence?from&to` groups DoseEvents by status. Pending doses are excluded from the
  percentage; an empty denominator reports 0.
- Deleting a medicine soft-deletes it, retires its schedules and removes future PENDING doses only.
  Taken and missed rows remain for history.
- 36 new API tests: medicine CRUD and validation, schedule replacement, DST and end-date generation,
  missed-dose transitions, take/undo idempotency, adherence maths and cross-user 404s. Shared tests
  grew from 17 to 36.

### Phase 3 — OCR, scans and confirmation

- FastAPI service in `services/ocr`: `POST /ocr` accepts one JPEG/PNG up to 8 MB, applies EXIF
  rotation, strips metadata, resizes to 1600 px on the long side and runs PaddleOCR 3.8.0
  (PP-OCRv6 medium, English) on CPU. `enable_mkldnn=False` works around a PaddlePaddle 3.3.x oneDNN
  crash. Health `/health` and readiness `/ready`; a missing model is a 503 `OCR_UNAVAILABLE`.
  The API logs no image bytes and no OCR text; OCR text lives only in the scan row until expiry.
- Deterministic extraction in `app/extract.py`, no model involved: strength (`mg`, `mcg`, `µg`, `g`,
  `ml`, `IU`, `%`, `250 mg/5 ml`, `100 IU/ml`), form (tablet, capsule, syrup, …), and name from
  lines ranked by text height and position while skipping manufacturer, batch, expiry and
  instruction lines. Up to five candidates per photo; one prescription can contain several.
- API scan module: magic-byte type validation, Sharp re-encode to JPEG (this is what strips EXIF),
  private disk storage (`SCAN_STORAGE_DIR`, mode 0600, `id.jpg` keys), an OCR client with a
  configurable timeout and Zod validation of the OCR contract. A failed, timed-out or invalid OCR
  response still creates a `FAILED` scan, so the app can offer manual entry.
- `POST /scans`, `GET /scans/:id`, `GET /scans/:id/image` (owner-only, `no-store`) and
  `POST /scans/:id/confirm`. Confirmation is user-checked fields only; `candidateIndex` selects
  which suggestion is being confirmed. The read, medicine insert and confirmation share a
  serializable transaction, so one candidate cannot produce two medicines; a `P2034` retry conflict
  maps to 409 `SCAN_CONFLICT`. The photo is removed when the last candidate is confirmed.
- Hourly `ScanJobs` cleanup deletes expired scans and files; it is skipped in tests.
- Shared `scan.ts` schemas: scan status, OCR field, candidate, line box, OCR result, scan fields
  (candidates + confirmed indexes), scan response and confirm body.
- Tests: 26 new OCR pytest cases (normalisation, extraction rules, the HTTP contract with a fake
  engine, evaluation-set sanity), 24 new API tests and 15 shared schema tests (upload, real-type
  rejection, 8 MB limit, isolation, candidate-by-candidate confirmation, double-confirm, processing
  scan, OCR failure/timeout/invalid payload, cleanup, image route). The scan e2e suite runs a local
  OCR stub that can answer, fail, time out or break the contract.
- Evaluation: 30 locally rendered made-up prescriptions with blur, glare, tilt, low light and JPEG
  noise, scored by `services/ocr/evaluation/run.py`. See `docs/ocr-evaluation.md`.

### Phase 4 — mobile app (auth, scan, review, schedule, list)

- Expo Router app with `(auth)` and `(app)` route groups. The `(app)` layout redirects to `/sign-in`
  unless the session is signed in; the root layout owns React Query and session bootstrap. Tabs are
  Today, Medicines, Scan and Settings with text labels only (the default chevron icon is suppressed).
- Session: tokens and the last user are stored in SecureStore on a phone and `localStorage` on web.
  The app paints the stored user immediately, then checks `GET /me`. Concurrent 401s share one
  single-flight refresh; a rejected refresh clears storage, empties the React Query cache and ends
  the session. Verified by replacing the stored tokens with invalid values and reloading: the app
  left Today and landed on sign-in.
- `apps/mobile/lib/api-client.ts` validates every response with the shared Zod schemas. Multipart
  upload uses a real `File` on web and `{ uri, name, type }` on native. HTTP and transport failures
  map to `ApiError`; a 401 whose refresh fails becomes `SessionExpiredError`.
- Screens: Today (doses grouped by local clock time, take/undo, progress), Scan (camera on a phone,
  photo library on web), Review (private photo, raw OCR text, suggested fields, editable fields,
  candidate switching, explicit "I checked these fields" box, FAILED and CONFIRMED states), Schedule
  (create/edit one schedule with validation), Medicines (list, detail, manual add, activate,
  delete), Settings (profile, IANA time zone, sign out) and the sign-in/sign-up forms.
- The account time zone decides "today" and every displayed clock time. `todayIsoInZone` and
  `dayRangeForIso` use Temporal, so DST gap/overlap days produce the correct absolute window and a
  Cairo dose at 08:00 reads 08:00 on a device in another zone.
- The scan photo needs the access token, so review fetches it directly: an object URL on web and an
  authenticated download into the cache on native. The token never appears in an image URL.
- Two issues surfaced only in the live browser run. The API's CORS methods omitted `PUT`, so saving
  a schedule failed in a real browser but not in supertest; `CORS_METHODS` is now shared by `main.ts`
  and the test app and a preflight e2e test covers it. The stats e2e test assumed the generated
  08:00 dose was outside its 24-hour window, which stopped being true after that clock time; it now
  deletes generated doses before seeding so it does not depend on the time of day.
- Mobile tests: 33 Vitest cases for date/time and DST helpers, schedule input building, the API
  client (refresh single-flight, upload, take/undo), and error copy.
- Live web flow against the real API and PaddleOCR: register → upload a rendered sample box →
  READY with `AMOXICILLIN / 500 mg / capsule` and the raw lines → review showed the image and text →
  form was edited to `Capsule` → confirm saved only that → schedule saved at 21:45 → Today showed
  the dose → take 200 then undo returned it to pending → medicine list → manual Paracetamol entry
  (skip schedule) → profile rename persisted through a reload → sign out and sign back in.
- Not verified on hardware: the in-app browser cannot drive the operating system's file chooser, so
  the upload used the same `POST /scans` endpoint from the API while the review UI ran in the app.
  No physical Android or iOS device was available, so the Phase 4 acceptance gate ("full flow works
  on a real phone") remains open even though the web target, type checker and client tests pass.

### Phase 5 — reminders, history and the offline queue

- `lib/notification-plan.ts` is a pure planner. It keeps only future PENDING doses, skips doses the
  user already marked taken offline, sorts them, merges doses that fall in the same minute into one
  notification, caps the queue at 60 (iOS keeps 64 pending requests), and builds the body from the
  account time zone. Lock-screen copy shows the dose text and time but **not** the medicine name
  unless the user opts in.
- `lib/reminder-notifications.ts` wraps expo-notifications behind guarded calls: foreground handler,
  a `Taken` / `Open` category, an Android high-importance private channel, permission read/request,
  date triggers with `alarmClock` delivery on Android, cancellation limited to the `dose:` prefix,
  the system-settings link, and the cold-start notification response.
- Android 12+ exact alarms: the app declares `SCHEDULE_EXACT_ALARM`, reads
  `getExactAlarmPermissionsAsync`, offers a settings prompt through
  `requestExactAlarmPermissionsAsync`, and warns on Today when access is denied.
- `lib/reminders.tsx` owns state for the signed-in app. It queries the next 14 days of PENDING doses,
  refills the nearest 60 on app open, after a dose change, after a sync or when the privacy setting
  changes, refreshes permission and the queue when the app becomes active, records the notification
  action, and cancels every dose notification on sign-out/unmount.
- `lib/offline-queue.ts` queues a taken dose by id and the tap instant, replaces a duplicate, replays
  in order and keeps the unsent entries after a network, `401` or server failure. A `400`, `404` or
  `410` is dropped because it can never succeed. The API already turns a MISSED dose into TAKEN when
  a valid past `takenAt` arrives; a new e2e test covers that exact sync.
- Device storage is split by platform. A phone uses SQLite (`device-storage.native.ts`, expo-sqlite,
  one row per user/dose); the web preview uses `localStorage` (`device-storage.ts`). Metro could not
  bundle expo-sqlite's wasm worker into the web export, and a platform split keeps the phone-only
  import out of the browser bundle entirely.
- History tab: 7- or 30-day range, All/Taken/Missed/Pending filters, newest-day-first grouping and
  clock labels in the account zone. It refetches on focus, so a take or a sync on Today is visible
  when the tab is opened. A queued take reads "Waiting to sync" until the server accepts it.
  Settings gained notification status, scheduled/upcoming counts, the lock-screen name switch
  (off by default), exact-alarm status and a queue count with "Sync now".
- The web target has no local notifications. It says so in Settings instead of pretending to
  schedule, while the offline queue and history work there and were exercised in the browser.
- Mobile tests grew from 33 to 55: planner (including offline-taken suppression), queue
  replay/partial failure, history ranges and grouping,
  plus the API client's `takenAt` and status-filter arguments.

### Phase 6 — web dashboard (R9, R10)

- `apps/web` now has a real dashboard instead of the Phase 0 page. Routes: `/login`, `/` (Overview),
  `/medicines`, `/medicines/:id`, `/history`, `/settings`. A `(app)` route-group layout guards the
  dashboard, redirects signed-out visitors to `/login`, and renders the sidebar, skip link, account
  footer and a global offline banner.
- **Client** (`src/lib/api.ts`): every response is parsed with the shared Zod schemas; the access
  token is a bearer token; a 401 triggers one single-flight refresh and one retry; `SessionExpiredError`
  clears the store, while a transport failure remains an offline error. Login, refresh and logout use
  the same endpoints as the phone app.
- **Session** (`src/lib/session.tsx`): the stored user paints the dashboard immediately, then `GET
  /me` confirms the token. A rejected refresh ends the session; a network failure keeps the saved
  session so the stale-data states can render. React Query owns server state.
- **Screens**:
  - Login with inline field errors, server/network errors and a redirect after sign-in.
  - Overview with today's doses (take/undo), today's progress, 7- and 30-day adherence, and explicit
    loading/empty/error/offline states.
  - Medicines with add, edit, schedule replacement (up to six times, ISO weekdays, start/end date,
    dose text), delete with confirmation, and an empty state. Deleting a medicine keeps history.
  - History with date range, medicine and status filters, day groups, taken times and totals. The
    medicine filter needs a new optional `medicineId` on `GET /doses`; the shared query schema, API
    service, shared test and dose e2e test were extended.
  - Settings with profile name/time zone, password change (revokes every session and returns to
    sign-in), phone-reminder explanation and account deletion confirmed by typing the email.
- **Time**: the browser never uses its own zone for dose data. `src/lib/time.ts` mirrors the mobile
  helpers with Temporal and `Intl`, using the account's IANA zone for today, ranges, grouping and
  clock labels, including DST gaps/overlaps.
- **States and accessibility**: skip link, landmark navigation, labelled inputs, `aria-current`,
  text-plus-colour status pills, ARIA progress bars, focus outlines, `role="alert"` errors and a
  global online/offline banner. Transitions are short and do not convey state by motion alone.
- **CORS**: `WEB_ORIGIN` is now a comma-separated allow-list, so the dashboard (`:3000`) and Expo web
  preview (`:3111`) can share one API. `main.ts` passes the array to Nest; an env unit test covers the
  list and an invalid URL.
- **Playwright**: `apps/web/playwright.config.ts` manages the API and Next dev servers (or reuses
  running ones) and runs Chromium with traces/screenshots on failure. `e2e/dashboard.spec.ts` covers
  signed-out redirect → login → add medicine → schedule three times → mark taken → make a past dose
  MISSED through public take/undo → History status/medicine/date filters → 7/30-day adherence →
  Settings → edit → delete → history remains. It registers a unique account and deletes it in
  `finally`.
- The e2e test chooses a fixed-offset IANA zone where it is about noon, so two schedule times are
  reliably past the missed grace period and one is in the future at any hour the suite runs. The
  MISSED transition uses the public API (take then undo), not a direct database write; the cron job
  itself stays covered by API integration tests.
- **Verified** locally: `pnpm verify` (52 shared + 101 API + 55 mobile tests), `pnpm format:check`, the
  Next production build, and `pnpm --filter @med/web test:e2e` against the live portable PostgreSQL
  and API. The Chromium flow passed (1 test, 13.9 s of test time).

### Phase 7 — hardening (security, accessibility, errors, logging)

- **App setup is shared.** `configureApp` in `apps/api/src/app.setup.ts` is used by `main.ts` and
  the e2e test app, so tests exercise the real HTTP stack. It sets the global prefix, Helmet,
  trust-proxy, request ids, CORS, the exception filter and shutdown hooks. Helmet sends a
  `default-src 'none'` CSP with `frame-ancestors 'none'`, `nosniff`, a referrer policy,
  `Cross-Origin-Resource-Policy: same-site`; HSTS (`max-age=15552000`) is production-only so a
  localhost development browser cannot cache an HTTPS redirect.
- **Browser sessions use cookies.** New `POST /auth/web/login`, `/auth/web/refresh` and
  `/auth/web/logout` wrap the existing auth service. `med_access` is httpOnly, `Path=/api/v1`,
  15 minutes; `med_refresh` is httpOnly, `Path=/api/v1/auth`, 30 days; `med_csrf` is readable,
  `Path=/`, and is echoed in `X-CSRF-Token`. All are `SameSite=Lax` and `Secure` in production; a
  successful login/refresh rotates the CSRF token. The mobile bearer endpoints are unchanged.
- **CSRF and origin checks.** A global `CsrfGuard` applies to unsafe requests only. Requests with
  session cookies must send a matching `X-CSRF-Token` (timing-safe compare) and an `Origin` in
  `WEB_ORIGIN`; login is exempt from the token (it has no session yet) but still requires an allowed
  origin. Bearer clients carry no cookies and are unaffected. Errors are `403 CSRF_FAILED` /
  `403 ORIGIN_NOT_ALLOWED`.
- **Rate limits.** `@nestjs/throttler` is global at 300 requests/minute per client, with tighter
  decorators on auth (10/minute) and `POST /scans` (12/minute). The 429 body uses the common error
  shape. `RATE_LIMIT_ENABLED=false` keeps the rest of the e2e suite deterministic; a dedicated file
  turns it on and proves both limits. `TRUST_PROXY` is opt-in because trusting a proxy that is not
  there lets clients spoof their address.
- **Request ids and logs.** Every request gets an `X-Request-Id` (a well-formed caller id is kept,
  otherwise a UUID) and error bodies repeat it as `requestId`. Request completion logs one line with
  method, path without query, status, duration and id. `StructuredLogger` emits JSON lines in
  production and readable text elsewhere; exception stacks are not written because they can embed
  values. Bodies, query strings, tokens and medical data are never logged.
- **Error tracking is scrubbed.** `TelemetryService` reports only `{ event, requestId, method,
  route, statusCode, errorName, errorCode }` to an optional `ERROR_TRACKING_URL`, with a timeout and
  fire-and-forget delivery. Messages, bodies, headers, query strings and stack traces never leave the
  process. Unit tests feed a message containing a medicine name and an email and assert neither is in
  the payload.
- **Health checks.** `GET /health` stays a dependency-free liveness probe. `GET /health/ready`
  performs `SELECT 1` and returns `503 { status: "unavailable" }` when PostgreSQL is down. Every API
  response is `Cache-Control: no-store` so authenticated JSON cannot be served from a shared cache or
  the back/forward cache after sign-out.
- **Web client.** `apps/web/src/lib/api.ts` now sends `credentials: "include"` and no bearer token.
  A 401 triggers one single-flight cookie refresh and one retry; refresh itself is CSRF-protected.
  `session.tsx` has four states: loading, signed in, signed out and `unavailable` with a retry
  button when the API cannot be reached. Logout clears the React Query cache. The Playwright test
  asserts the access/refresh cookies are httpOnly, the CSRF cookie is readable, and no dashboard
  session remains in `localStorage`.
- **Next security headers.** `apps/web/next.config.ts` sets `nosniff`, `X-Frame-Options: DENY`,
  referrer policy, `Permissions-Policy` (camera/microphone/geolocation/payment off), COOP and
  production HSTS, disables `X-Powered-By` and the dev-tools indicator.
- **Accessibility.** `@axe-core/playwright` runs WCAG 2.0/2.1 A and AA rules on login, overview,
  medicines (empty), medicine detail, history and settings. The flow passes with zero violations.
  The dev-tools overlay is excluded as a browser-chrome surface (and disabled in the config).
- **Dependencies.** `pnpm audit --prod` reported one high (`effect@3.20.0` via
  `@prisma/config`) and two moderate (`minimatch@10.2.6` via `@expo/fingerprint`) advisories. Root
  pnpm overrides pin the patched `effect@3.22.1` and the already-present `minimatch@11.0.13`;
  `pnpm audit --prod --audit-level high` is now clean and runs in CI before the build.
- **CI.** The `node` job gained the audit step. A new `web-e2e` job starts PostgreSQL 18, installs
  Chromium with system dependencies, applies migrations and runs the Playwright flow; the config
  starts the API and Next servers itself when `CI=true`. The same path was exercised locally with
  `CI=true` (both servers started by Playwright, 1 test passed).
- **Tests.** 30 new API tests (7 web-session/cookie, 7 health/request-id/headers, 2 rate limit,
  5 cookie serialisation, 3 telemetry, 2 structured logger, 2 env, 2 CORS additions) and 5 new
  shared tests (session response and readiness schemas), plus the axe assertions and the sign-out
  cookie check inside the Playwright flow.

## Verified locally (2026-12-13 to 2026-12-14)

| Check | Command | Result |
|---|---|---|
| Install | `pnpm install` | Pass, lockfile updated |
| Format | `pnpm format:check` | Pass, all files use Prettier style |
| Lint | `pnpm lint` | Pass, no errors or warnings |
| Typecheck | `pnpm typecheck` | Pass in shared, api, web, mobile (api includes tests) |
| Unit tests | `pnpm test` | Pass: 57 shared + 131 api (unit + e2e) + 55 mobile tests |
| Build | `pnpm verify` (build step) | Pass: shared (tsc), api (nest), web (Next 16.5.1) |
| Web dashboard flow | `pnpm test:e2e` (Playwright, Chromium) | Pass: 1 test, 26.4 s; login, medicine CRUD/schedule, take, missed via take+undo, history filters, 50% adherence, settings, sign-out cookie clearing; test account deleted |
| Web session cookies | `apps/api/test/web-auth.e2e.test.ts` | Pass: httpOnly access/refresh cookies, CSRF cookie readable, login/refresh rotation, replay revokes the family, logout clears 3 cookies and revokes |
| CSRF and origin | same file | Pass: cookie mutation without/with a wrong token is 403 `CSRF_FAILED`; missing/foreign origin cannot log in; bearer mutation still succeeds without CSRF |
| Rate limits | `apps/api/test/rate-limit.e2e.test.ts` | Pass: 11th login is 429, 13th upload is 429, earlier attempts are not |
| Health, ids, headers | `apps/api/test/health.e2e.test.ts` | Pass: liveness 200 without DB; readiness 200 + `no-store`; UUID request id, caller id kept, unsafe id replaced, id in error body; nosniff/CSP/frame/referrer headers; no HSTS in test |
| Dependency audit | `pnpm audit --prod --audit-level high` | Pass: no known vulnerabilities after pinning `effect@3.22.1` and `minimatch@11.0.13` |
| Accessibility | Playwright + `@axe-core/playwright` | Pass: WCAG 2.0/2.1 A/AA scans on login, overview, medicines, detail, history and settings with zero violations |
| Playwright CI path | `CI=true pnpm --filter @med/web test:e2e` | Pass: Playwright started API and Next itself, 1 test passed in 39.4 s |
| Mobile export | `expo export --platform web / android / ios` | Pass, Metro resolves the platform storage split and expo-notifications |
| CORS preflight | `apps/api/test/cors.e2e.test.ts` | 204 for `PUT`, `GET,POST,PUT,PATCH,DELETE` allowed |
| CORS allow-list | `apps/api/src/config/env.test.ts` | Comma-separated `WEB_ORIGIN` parses to an origin array; invalid origin rejected |
| Mobile flow (web) | register → scan → review/edit/confirm → schedule → Today take/undo → list → profile → sign out/in | Pass against the live API and PaddleOCR; 1 medicine, 1 schedule, 1 dose generated; profile persisted across reload |
| Session expiry (web) | invalid stored access and refresh tokens, reload | Pass: `/me` 401, refresh 400, session cleared and sign-in shown |
| History (web) | 7/30-day range, All/Taken/Missed/Pending filters, day groups | Pass: 2 doses grouped Today/Yesterday, Taken filter showed 1 dose, Missed showed the empty state |
| History offline (web) | load History, stop API, leave and reopen the tab | Pass: "Offline" notice above the last rows loaded; retries exhausted after a few seconds |
| History queue label (web) | stop API → Mark taken → open History | Pass: row shows "Saved on this phone at …" and "Waiting to sync"; Sync now after restart made it "Taken at …" |
| Offline queue (web) | stop API → Mark taken → undo offline → Mark taken → restart API → Sync now | Pass: queue stored `{doseId,takenAt}`, card showed "Waiting to sync", offline undo cleared it, sync replayed the original 02:26 take and the API stored TAKEN |
| Offline cache (web) | stop API with Today loaded, refetch fails | Pass: last doses stay visible behind an "Offline" notice instead of an error page (fixed after the first run exposed the error page) |
| Reminders (web) | open Settings | Pass: "Reminders run on the phone app" notice; no notification code executes in the browser |
| Physical phone | — | **Not run**, no Android/iOS device available (see Known problems) |
| Notification device tests | reboot, app closed, battery saver, timezone change | **Not run**, no device; permission/exact-alarm UI and bundles are the current evidence |
| Migration | `pnpm --filter @med/api prisma:deploy` | `20261213070000_init` applied to `med` |
| Medicines (live) | create → schedule 2 times/day → list doses → take → undo | 28 doses over 14 days; take 200, undo of a past dose became MISSED |
| Adherence (live) | `GET /stats/adherence` after one take and one undo-to-missed | taken 1, missed 1, pending 26, 50%; delete kept the 2 history rows |
| Auth (live) | register → `/me` → PATCH → refresh → replay → logout | Registration 201, profile and rename 200, refresh rotated, replayed refresh 401, no-token `/me` 401 |
| Isolation (live) | User A patches `/me`, then B reads `/me`; A requests `/users/<B>` | B unchanged, A changed, cross-user route 404 |
| Isolation (tests) | e2e + `UserScope` unit tests | A cannot read/update/delete B's account, medicines or doses; scoped filters exclude B's rows |
| Docker compose | `docker compose -f infra/docker-compose.yml up -d` | **Not run**, Docker cannot start on this machine (see below) |
| Mobile bundle | `expo export --platform android` (Phase 0) | Pass, Metro resolves `@med/shared` |
| OCR tests | `.venv\Scripts\python.exe -m pytest -q` in `services/ocr` | 29 passed |
| OCR (live) | real `PaddleOCR` inference on a rendered box photo | `AMOXICILLIN / 500 mg / capsule` extracted |
| Scan flow (live) | real OCR service → `POST /scans` → `GET /scans/:id/image` → confirm | READY with one candidate, 0 medicines before confirm, image 200 `image/jpeg`, confirm created 1 medicine, image 404 and second confirm 409 after |
| OCR evaluation | `python -m evaluation.run --report ../../docs/ocr-evaluation.md` | Name 30/30, strength 30/30; see `docs/ocr-evaluation.md` |

The Phase 1 database checks ran against portable PostgreSQL 18 binaries (18.2 originally, 18.7 for
the Phase 4 run) extracted to `%TEMP%\med-pg18`, data in `%TEMP%\med-pgdata`, trust auth on
`localhost:5432`, with the `med` and `med_test` databases created by hand. That data directory
disappears on reboot; Docker or a hosted database replaces it for normal development.

## Decisions

- Versions were taken from the npm registry and official templates on 2026-12-13, not from memory:
  Expo `~58.1.3` / RN `0.88.2` / React `19.3.0`, Next `16.5.1`, NestJS `12.6.3`, Prisma `7.10.1`,
  Zod `4.6.7`, Vitest `5.1.2`, Tailwind `4.3.5`, Node 22.
- **NestJS 12 is ESM-only** (`"type": "module"`), so `apps/api` is an ESM package built with the Nest
  CLI. Dev uses `nest start --watch` (tsc) rather than `tsx`, because esbuild cannot emit the
  decorator metadata Nest's DI relies on.
- `@med/shared` is ESM-only and apps consume its built `dist`. Metro cannot map `./x.js` specifiers
  to `.ts` sources, so the root `dev*`, `test` and `typecheck` scripts build it first.
- No Turborepo: pnpm's recursive, dependency-ordered commands are enough at this size.
- TypeScript's `baseUrl` is gone in TS 6; path mapping is not used. Packages resolve `@med/shared`
  through its `exports` map.
- The initial migration was generated with `prisma migrate diff --from-empty --to-schema` because no
  database was reachable while writing it; it is the same SQL `migrate dev` produces for this
  schema. Future migrations use `pnpm --filter @med/api prisma:migrate`.
- The Prisma client connects lazily so `GET /health` still answers when PostgreSQL is down. A real
  readiness probe belongs to Phase 7.
- `UserScope` exists from day one so Phase 2 repositories cannot forget the `userId` filter. The
  isolation test seeds medicines and doses directly and proves scoped queries exclude the other
  user.
- Errors use Nest exceptions with a `code`; the global filter keeps the single
  `{ code, message, details? }` shape from the plan. Unauthorised access is 401, another user's
  resource is 404.
- One live schedule per medicine. Replacing it deletes future PENDING doses and regenerates; taken
  and missed rows are never touched, matching section 7 of the plan. There is no separate schedule
  id route because the clients edit the medicine's schedule as a whole.
- Dose times are stored as local `HH:mm` and converted per date with Temporal. Disambiguation is
  Temporal's `compatible`: a nonexistent time moves forward by the DST gap, an ambiguous time picks
  the earlier instant.
- `daysOfWeek` uses ISO weekdays (1 = Monday) to match Temporal, and an empty array means every day.
- The generation window is 14 local days including today (today + 13). Jobs only extend; they never
  rewrite history. Job bodies are skipped in tests so cron timing cannot race the suite.
- Adherence excludes PENDING doses from the percentage so the number reflects judged doses only;
  a range with no judged doses reports 0.
- **OCR runs in its own service.** The API never imports Python and the model stays off the request
  path of the main process; the OCR service is private and has no persistence. The API talks to it
  over HTTP with a 20 s default timeout.
- **Extraction stays deterministic.** PaddleOCR returns lines; ranking and field rules are plain
  Python so they are testable without the model and cannot invent a medicine name from an LLM.
- **A failed scan is a product state, not an error page.** OCR failure, timeout or a contract
  mismatch still returns 201 with `FAILED`, and manual confirmation works. Upload-level errors
  (missing file, wrong type, too large) are 400/415/413 because no scan exists yet.
- **The photo is private and temporary.** It is served only to its owner with `Cache-Control:
  no-store`, re-encoded to drop EXIF, deleted when every candidate is confirmed and deleted with
  expired scans after 24 hours. The API stores it behind an opaque `id.jpg` key.
- **One photo, several medicines.** `candidateIndex` is explicit only when OCR found more than one
  candidate; a single-candidate scan defaults to index 0. Confirmed indexes live in the scan's
  `fields` JSON (`{ candidates, confirmed }`), so no migration was needed and older array-shaped
  `fields` values still read correctly.
- **Confirmation is serializable.** The scan is re-read inside the transaction, so two concurrent
  confirms cannot both succeed; a serialization failure returns 409 and the app can retry.
- **CI does not install Paddle.** The pytest suite uses a fake engine; `requirements-test.txt`
  keeps the CI job small and fast, while `requirements.txt` pins the real runtime for deployment.
- **The mobile session is optimistic but checked.** The stored user paints the first screen, then
  `/me` confirms the access token; refresh is single-flight so a burst of 401s rotates once. A
  rejected refresh clears the stored blob and ends the app session instead of leaving dead screens.
- **Tokens never travel in URLs.** The scan photo is fetched with the access token and rendered from
  an object URL on web or a cached file on a phone, so no signed URL or query token exists.
- **The mobile client trusts the shared schemas.** Every response is parsed before use; a contract
  drift shows an error state rather than a half-rendered medicine.
- **The account time zone owns the day.** Today's range and every clock label use the profile's IANA
  zone via Temporal, not the phone's current zone, matching how the API generated the doses.
- **Labels-only tabs and typed dates.** No icon library or native date picker was added in Phase 4;
  the tab bar uses text labels and schedule dates are validated `YYYY-MM-DD` fields, keeping the
  dependency surface small.
- **CORS methods are shared with the test app.** The schedule route is the only `PUT`; keeping one
  list in `config/cors.ts` means a preflight regression fails a test instead of only a browser.
- **The phone schedules the nearest 60 dose times.** Doses in the same minute are merged and the
  planner is pure, so the iOS 64-request budget and the merge rule are tested in Vitest rather than
  discovered on a device. "Open the app" is the refill mechanism when more than 60 times are queued.
- **The lock screen is private by default.** Reminder bodies contain the dose text and time only;
  medicine names require an explicit opt-in stored on the device. Notification `data` carries dose
  ids, which the lock screen does not render.
- **The Taken action opens the app.** expo-notifications has no background task that could replay a
  notification action while the process is killed, so a background "Taken" could silently do
  nothing. Opening the app guarantees the take is recorded (or queued offline).
- **The offline queue stores the tap time, not the sync time.** A queued take sends its original
  `takenAt`; the API accepts a valid past instant and overrides MISSED. Permanent rejections
  (`400/404/410`) are dropped, while a network, `401` or server failure keeps the rest for later.
- **Storage is platform-split.** expo-sqlite is used on the phone; the web preview uses
  `localStorage`. Metro's web export cannot resolve expo-sqlite's wasm worker, and the split keeps
  the phone-only import out of the web bundle while preserving the same queue logic on both.
- **Android exact alarms are a first-class check.** Android 12+ can defer alarms; the app declares
  `SCHEDULE_EXACT_ALARM`, uses `alarmClock` delivery, reads the permission and offers the system
  prompt instead of assuming reminders are exact.
- **The web preview says notifications are unsupported.** It does not fake a reminder or hide the
  limitation; the same screen still demonstrates history and the offline queue.
- **Phase 6 shipped bearer tokens in `localStorage` deliberately, then replaced them.** Keeping
  the proven login/refresh contract made the dashboard work end-to-end before hardening, with the
  XSS risk recorded as a known problem. Phase 7 removed the token store; the historical decision is
  kept here so the risk and the later fix are both visible.
- **Server state is React Query, not server components.** The dashboard is a client application
  because the session is an API-issued cookie and the API is cross-origin; pages still render static
  shells and explicit loading/error states rather than blocking on a server fetch.
- **Browser sessions are httpOnly cookies plus double-submit CSRF.** Tokens never reach page
  JavaScript. The readable CSRF cookie is not a credential on its own: a mutation also needs an
  allowed `Origin`, and the server compares the header and cookie in constant time. Bearer clients
  skip the check because they carry no ambient cookie. Cookies are `SameSite=Lax`, so the production
  API must be same-site with the dashboard (the Phase 8 reverse proxy serves `/api/v1` on the web
  origin).
- **Rate limiting is deliberately in-process for now.** One API instance is the Phase 5 job
  assumption anyway. A multi-replica deployment in Phase 8 needs a shared store (or one replica for
  mutations) before these limits are exact; the current limiter still bounds a single instance.
  Limiting is disabled in most e2e files so account setup cannot exhaust the auth budget, and one
  focused file turns it on.
- **Proxy trust is opt-in.** `TRUST_PROXY=false` by default: Express then ignores `X-Forwarded-For`,
  so a direct client cannot choose its rate-limit key. The production compose sets it to true
  because the reverse proxy is the only path to the API.
- **Logs and telemetry are allow-listed.** A structured logger writes fixed fields, and the error
  reporter builds a new object from a whitelist rather than serialising the exception. This is
  stricter than redacting known patterns and survives future error messages that happen to contain
  a medicine name.
- **HSTS is production-only.** Sending it from a localhost development server would make the
  browser force HTTPS on that host and break the plain-HTTP dev setup. The production compose is
  the place that proves the header over TLS.
- **Readiness is separate from liveness.** The load balancer can restart a process whose database
  is down, but the liveness probe must not fail just because PostgreSQL is briefly unavailable.
- **The axe run covers the product surfaces, not browser chrome.** The Next dev-tools overlay is
  disabled in the config and excluded from the scan; the six user screens are scanned with WCAG
  2.0/2.1 A/AA tags after their content loads. Keyboard-only operation, screen-reader output and
  other browsers remain manual work, so this is an automated baseline, not a conformance claim.
- **Audit fixes are pinned overrides, not silent ignores.** `effect` is a Prisma config
  dependency and `minimatch` arrives through Expo's fingerprinting tool. Both patched versions are
  compatible and already resolvable, so the root `pnpm.overrides` pins them and CI fails on future
  high advisories instead of keeping an allow-list.
- **CORS is an allow-list, not a wildcard.** `WEB_ORIGIN` accepts a comma-separated list so the
  dashboard and the Expo web preview can use one API. Adding an origin is an environment change,
  not a code change.
- **History filters by medicine at the API.** The web filter sends `medicineId` to `GET /doses`
  instead of fetching everything and filtering in the browser; the shared schema rejects an empty id
  and the e2e test proves another user's medicine id returns no rows.
- **A missed dose in the Playwright flow comes from the public API.** The test schedules a dose
  older than the grace period, takes it and undoes it, which exercises the same transition a late
  sync uses without a test-only endpoint or direct database access. The test picks a fixed-offset
  zone where it is local noon so this is deterministic at any hour.
- **The dashboard's offline state is read-only.** It keeps the last data loaded in the tab and says
  changes need a connection; unlike the phone, it does not queue web mutations. The phone queue
  remains the offline path for recording a dose.
- **History shows the first 200 matching doses with an explicit note.** The default ranges are small,
  and a wider range asks the user to narrow it rather than hiding rows silently. Pagination is a
  future improvement, not a correctness claim.

## Remaining

- Phase 5 source and tests are complete; its device acceptance gate (section 7) is still open because
  no physical Android or iOS device was available.
- Phase 6 is complete: the Playwright flow for R9 and R10 passes.
- Phase 7 is complete for the security, reliability, accessibility, logging and CI parts of section
  9. The section-9 items assigned to Phase 8 remain: Docker images and production compose, HTTPS
  reverse proxy, separate production settings, rollback steps, EAS preview/production profiles, the
  daily backup and a tested restore.
- Phase 8 also owes the demo seed and the documents in section 12: OpenAPI, architecture and ER
  diagrams, test report, deployment guide, user guide and known limits.

## Known problems

- **Docker cannot run on this machine.** Docker Desktop installed, but Windows 11 Home needs WSL2:
  `wsl --install --no-distribution` fails without elevation and the packaged WSL app refuses to
  install without administrator rights (`0x80073d28`). It needs an admin to install WSL2 and a
  reboot; after that `docker compose` should be re-checked.
- The temporary PostgreSQL instance is not managed by the repo. Do not rely on it surviving a
  reboot, and never point it at real data.
- Rate limiting is in process memory, per API instance. A multi-replica deployment either needs a
  shared throttler store or must keep one instance for request handling; otherwise each replica
  allows the full budget. The e2e suite also disables throttling in all but one file.
- Access tokens stay valid until they expire (15 minutes) after logout or a password change, by
  design; only refresh tokens are revoked immediately. A stolen access token is therefore usable for
  up to its remaining lifetime.
- The cookie flow has only been exercised over plain HTTP on localhost. `Secure`, HSTS and the
  reverse proxy are production settings that need the Phase 8 deployment to be verified; the local
  tests use the non-Secure development cookie on purpose.
- Cookies are host-only and `SameSite=Lax`, so the production API must be served on the same site
  as the dashboard (a proxy path such as `/api/v1`). A separate `api.example.com` origin would make
  the CSRF cookie unreadable by the dashboard and require a deliberate cross-site cookie design.
- Error tracking is implemented and unit-tested against a stubbed endpoint, but no real tracker was
  configured or run here, and delivery failures are silent by design.
- The axe scans are Chromium-only and cover six data-loaded screens. Keyboard-only navigation,
  screen-reader announcements, zoom/reflow and Firefox/WebKit are not automated; treat the zero
  violations as a baseline, not WCAG conformance.
- The Playwright job is in CI but has not run on GitHub Actions from this machine. The local
  `CI=true` run proves the config starts both servers; the job still needs its first real run.
  Locally the flow assumes the portable PostgreSQL and root `.env`.
- The dashboard is a client-rendered application with no service worker. An offline tab can read the
  last React Query data in that tab, but a reload while offline loses it; web mutations are not
  queued. The phone app remains the offline path for recording doses.
- The History screen fetches at most 200 doses and says so when there are more, rather than
  implementing pagination. A user with a very long range must narrow the filters.
- The global offline banner uses `navigator.onLine`, which can report a connection while the API is
  unreachable. The per-screen request errors remain the authoritative failure state.
- CORS must list exact origins; a change of dashboard port or hostname requires a `WEB_ORIGIN`
  update. There is no wildcard.
- When the API is unreachable at startup, the dashboard shows an `unavailable` notice with a retry
  button instead of guessing. It does not cache a signed-out state; a recovered API re-checks the
  session. A genuinely revoked session still lands on `/login` after a rejected refresh.
- Signing out while the API is unreachable clears the dashboard but cannot delete the httpOnly
  cookies. The next successful load can therefore restore the session until the access cookie
  expires or the refresh token is revoked; signing out with a connection revokes it (the Playwright
  flow now covers that path).
- The cron jobs assume one API instance. Running several replicas would duplicate work; the unique
  constraint makes generation harmless, but Phase 7/8 should add a distributed lock or a single
  scheduler process for the missed-dose and scan-cleanup jobs (both are idempotent, so the risk is
  wasted queries).
- Scan photos are stored on local disk. Several API replicas or containers without a shared volume
  would not see each other's uploads; Phase 8 should move `SCAN_STORAGE_DIR` to object storage or a
  shared volume. A crash between writing the file and the database update can also leave an orphan
  file that the row-based cleanup cannot see.
- The review screen must fetch `GET /scans/:id/image` with the access token; the mobile client now
  does this (object URL on web, cached download on native). A signed URL remains an option if a
  future target cannot send headers.
- OCR accuracy is measured on rendered labels, not camera photos (see `docs/ocr-evaluation.md`), and
  the evaluation fixture is synthetic. Real boxes with curved foil, small print and Arabic panels
  will score lower until a private real-photo set is added.
- Dose generation catches invalid time zones per user, so one broken account cannot stop the job,
  but the failure is silent apart from the job-level error log.
- No OpenAPI document yet (Phase 8 deliverable); the endpoint table in the README is the current
  reference.
- The mobile app has not run on a physical Android or iOS device. Expo web was exercised end-to-end
  against the real API and PaddleOCR, and the web, Android and iOS exports pass, but camera/gallery
  permissions, SecureStore and native file paths need a device run to close Phase 4's acceptance
  gate. The in-app browser also cannot drive the OS file chooser, so R1's picker was verified by the
  same upload endpoint plus client tests rather than a click-through.
- **No notification has ever fired on a device.** Phase 5's gate (section 7: reboot, app closed,
  battery saver, timezone change) cannot be closed here. The planner, queue, permission reads and
  bundles are tested, but delivery timing, the Taken/Open actions, the iOS 64-request cap, the
  Android channel and cold-start handling need Android and iOS hardware. Do not present Phase 5 as
  device-verified.
- The nearest-60 schedule is built from a network fetch. If the app is opened offline, it keeps the
  notifications already scheduled but cannot add later ones until a successful fetch; the 14-day
  generation window assumes the app is opened within that time.
- Android exact alarms remain user-controlled. Without `SCHEDULE_EXACT_ALARM` access (Android 14
  denies it by default), Android falls back to best-effort delivery, and aggressive OEM battery
  managers may defer reminders further. The UI warns and offers the system prompt, but this was not
  exercised on hardware.
- Reminders are local to one phone. A second device, a reinstall or a cleared app store loses the
  scheduled queue until the app is opened and refills it; there is no server push in Phase 5.
- The queue is deleted on confirm, but a queued take is intentionally kept after sign-out under the
  old user's storage key so an expired session does not lose the action. On a shared phone this
  leaves dose ids and tap times in app-private storage; a future privacy pass may expire them.
- `pnpm install` warns that `@react-native/community-cli-plugin@0.88.2` expects
  `@react-native/metro-config@0.88.2` but found `0.89.0`. Bundling works on web; confirm the Metro
  toolchain on a device.
- PaddlePaddle 3.3.1 + PaddleOCR 3.8.0 run on Windows with Python 3.13 (cp313 wheel, verified by
  real inference). Linux wheels and the future container image are unverified; pin them when the
  OCR image is built in Phase 8.
- Python 3.8 is the default `python` on this machine; use `py -3.13` for `services/ocr`.
- `apps/api` reads `.env` from the repo root only in development; production must inject variables.
