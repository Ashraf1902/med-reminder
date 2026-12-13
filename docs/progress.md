# Progress

Updated: 2026-12-13 (Phase 4)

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

## Verified locally (2026-12-13)

| Check | Command | Result |
|---|---|---|
| Install | `pnpm install` | Pass, lockfile updated |
| Format | `pnpm format:check` | Pass, all files use Prettier style |
| Lint | `pnpm lint` | Pass, no errors or warnings |
| Typecheck | `pnpm typecheck` | Pass in shared, api, web, mobile (api includes tests) |
| Unit tests | `pnpm test` | Pass: 51 shared + 98 api (unit + e2e) + 33 mobile tests |
| Build | `pnpm verify` (build step) | Pass: shared (tsc), api (nest), web (Next 16.5.1) |
| Mobile export | `pnpm --filter @med/mobile export:web` | Pass, static web build in `apps/mobile/dist` |
| CORS preflight | `apps/api/test/cors.e2e.test.ts` | 204 for `PUT`, `GET,POST,PUT,PATCH,DELETE` allowed |
| Mobile flow (web) | register → scan → review/edit/confirm → schedule → Today take/undo → list → profile → sign out/in | Pass against the live API and PaddleOCR; 1 medicine, 1 schedule, 1 dose generated; profile persisted across reload |
| Session expiry (web) | invalid stored access and refresh tokens, reload | Pass: `/me` 401, refresh 400, session cleared and sign-in shown |
| Physical phone | — | **Not run**, no Android/iOS device available (see Known problems) |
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

## Remaining

- Phase 5: notifications, reminder history and the offline queue.
- Phases 6–8 per `PLAN.md` section 10.

## Known problems

- **Docker cannot run on this machine.** Docker Desktop installed, but Windows 11 Home needs WSL2:
  `wsl --install --no-distribution` fails without elevation and the packaged WSL app refuses to
  install without administrator rights (`0x80073d28`). It needs an admin to install WSL2 and a
  reboot; after that `docker compose` should be re-checked.
- The temporary PostgreSQL instance is not managed by the repo. Do not rely on it surviving a
  reboot, and never point it at real data.
- Auth endpoints have no rate limiting yet; section 9 puts rate limits in Phase 7. Access tokens
  stay valid until they expire (15 minutes) after logout or a password change, by design.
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
  against the real API and PaddleOCR, and the web export passes, but camera/gallery permissions,
  SecureStore and native file paths need a device run to close Phase 4's acceptance gate. The
  in-app browser also cannot drive the OS file chooser, so R1's picker was verified by the same
  upload endpoint plus client tests rather than a click-through.
- `pnpm install` warns that `@react-native/community-cli-plugin@0.88.2` expects
  `@react-native/metro-config@0.88.2` but found `0.89.0`. Bundling works on web; confirm the Metro
  toolchain on a device.
- PaddlePaddle 3.3.1 + PaddleOCR 3.8.0 run on Windows with Python 3.13 (cp313 wheel, verified by
  real inference). Linux wheels and the future container image are unverified; pin them when the
  OCR image is built in Phase 8.
- Python 3.8 is the default `python` on this machine; use `py -3.13` for `services/ocr`.
- `apps/api` reads `.env` from the repo root only in development; production must inject variables.
