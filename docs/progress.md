# Progress

Updated: 2026-12-13 (Phase 2)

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

## Verified locally (2026-12-13)

| Check | Command | Result |
|---|---|---|
| Install | `pnpm install` | Pass, lockfile updated |
| Format | `pnpm format:check` | Pass, all files use Prettier style |
| Lint | `pnpm lint` | Pass, no errors or warnings |
| Typecheck | `pnpm typecheck` | Pass in shared, api, web, mobile (api includes tests) |
| Unit tests | `pnpm test` | Pass: 36 shared + 73 api tests (unit + e2e) |
| Build | `pnpm verify` (build step) | Pass: shared (tsc), api (nest), web (Next 16.5.1) |
| Migration | `pnpm --filter @med/api prisma:deploy` | `20261213070000_init` applied to `med` |
| Medicines (live) | create → schedule 2 times/day → list doses → take → undo | 28 doses over 14 days; take 200, undo of a past dose became MISSED |
| Adherence (live) | `GET /stats/adherence` after one take and one undo-to-missed | taken 1, missed 1, pending 26, 50%; delete kept the 2 history rows |
| Auth (live) | register → `/me` → PATCH → refresh → replay → logout | Registration 201, profile and rename 200, refresh rotated, replayed refresh 401, no-token `/me` 401 |
| Isolation (live) | User A patches `/me`, then B reads `/me`; A requests `/users/<B>` | B unchanged, A changed, cross-user route 404 |
| Isolation (tests) | e2e + `UserScope` unit tests | A cannot read/update/delete B's account, medicines or doses; scoped filters exclude B's rows |
| Docker compose | `docker compose -f infra/docker-compose.yml up -d` | **Not run**, Docker cannot start on this machine (see below) |
| Mobile bundle | `expo export --platform android` (Phase 0) | Pass, Metro resolves `@med/shared` |
| OCR tests | `py -3.13 -m pytest -q` in `services/ocr` (Phase 0) | 3 passed |

The Phase 1 database checks ran against portable PostgreSQL 18.2 binaries extracted to
`%TEMP%\med-pg18`, data in `%TEMP%\med-pgdata`, trust auth on `localhost:5432`, with the
`med` and `med_test` databases created by hand. That data directory disappears on reboot; Docker
or a hosted database replaces it for normal development.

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

## Remaining

- Phase 3: OCR service, upload, extraction, confirm endpoint and the accuracy report.
- Phases 4–8 per `PLAN.md` section 10.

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
  scheduler process for the missed-dose job (it is idempotent too, so the risk is wasted queries).
- Dose generation catches invalid time zones per user, so one broken account cannot stop the job,
  but the failure is silent apart from the job-level error log.
- No OpenAPI document yet (Phase 8 deliverable); the endpoint table in the README is the current
  reference.
- The mobile app has not run on a real device or emulator yet; only the production Android bundle
  was generated. Device checks belong to Phases 4 and 5.
- `pnpm install` warns that `@react-native/community-cli-plugin@0.88.2` expects
  `@react-native/metro-config@0.88.2` but found `0.89.0`. Bundling works, but Phase 4 must confirm
  the Metro toolchain on a device.
- PaddleOCR wheels on Python 3.13/3.14 and Windows are unverified; Phase 3 must confirm the
  supported Python version before pinning the OCR image.
- Python 3.8 is the default `python` on this machine; use `py -3.13` for `services/ocr`.
- `apps/api` reads `.env` from the repo root only in development; production must inject variables.
