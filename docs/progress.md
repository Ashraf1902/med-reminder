# Progress

Updated: 2026-12-13 (Phase 0)

## Done

- pnpm workspace monorepo (`apps/*`, `packages/*`), Node 22, TypeScript 6.0.3 (the version Expo SDK 58
  uses; `typescript-eslint` 8.x does not support TypeScript 7 yet), strict config.
- Root Prettier and ESLint 10 flat config. `@typescript-eslint/no-explicit-any` is an error.
- `packages/shared`: Zod schemas for the health and error responses plus `APP_NAME`, `API_PREFIX`,
  `SAFETY_NOTICE`. Emitted as ESM to `dist`.
- `apps/api`: NestJS 12 skeleton with `GET /api/v1/health`, validated environment loading and unit
  tests for the env schema.
- `apps/web`: Next.js 16.5 App Router with Tailwind CSS 4, a placeholder landing page and baseline
  security headers.
- `apps/mobile`: Expo SDK 58 + Expo Router skeleton with a placeholder Today screen showing the
  safety notice.
- `services/ocr`: FastAPI skeleton with `/health`, `/ready` and pytest tests. PaddleOCR, image
  validation and extraction belong to Phase 3.
- `infra/docker-compose.yml`: PostgreSQL 18 with a healthcheck and named volume.
- CI: GitHub Actions running format check, lint, typecheck, tests and build on Node 22, plus the OCR
  test job on Python 3.13.
- Root/API/web/mobile `.env.example` files; `pnpm-lock.yaml` committed.

## Verified locally (2026-12-13)

| Check | Command | Result |
|---|---|---|
| Install | `pnpm install` | Pass, ~900 packages, lockfile written |
| Format | `pnpm format:check` | Pass, all files use Prettier style |
| Lint | `pnpm lint` | Pass, no errors or warnings |
| Typecheck | `pnpm typecheck` | Pass in shared, api, web, mobile |
| Unit tests | `pnpm test` | Pass: 5 shared + 5 api tests |
| Build | `pnpm build` | Pass: shared (tsc), api (nest), web (Next 16.5.1) |
| API health | `node dist/main.js` + `GET localhost:4111/api/v1/health` | `{"status":"ok","service":"api","version":"0.0.0","uptimeSeconds":5}` |
| Web start | `next start --port 3111` + `GET /` | HTTP 200, safety notice rendered from `@med/shared` |
| Mobile bundle | `expo export --platform android` | Pass, Hermes bundle 3.1 MB from the Expo Router entry |
| OCR tests | `py -3.13 -m pytest -q` in `services/ocr` | 3 passed |
| Docker compose | `docker compose -f infra/docker-compose.yml up -d` | **Not run**, Docker is not installed |

## Decisions

- Versions were taken from the npm registry and official templates on 2026-12-13, not from memory:
  Expo `~58.1.3` / RN `0.88.2` / React `19.3.0`, Next `16.5.1`, NestJS `12.6.3`, Prisma `7.10.1`
  (Phase 1), Zod `4.6.7`, Vitest `5.1.2`, Tailwind `4.3.5`, Node 22.
- **NestJS 12 is ESM-only** (`"type": "module"`), so `apps/api` is an ESM package built with the Nest
  CLI. Dev uses `nest start --watch` (tsc) rather than `tsx`, because esbuild cannot emit the
  decorator metadata Nest's DI relies on.
- `@med/shared` is ESM-only and apps consume its built `dist`. Metro cannot map `./x.js` specifiers
  to `.ts` sources, so the root `dev*` and `typecheck` scripts run `build:shared` first.
- No Turborepo/Turbo: pnpm's recursive, dependency-ordered commands are enough at this size.
  Revisit if build times grow in Phase 6.
- TypeScript's `baseUrl` is gone in TS 6; path mapping is not used. Packages resolve `@med/shared`
  through its `exports` map.
- Docker is not installed on the development machine, so the compose file is written but its start
  is not verified. PostgreSQL for Phase 1 will use either Docker or a hosted Neon database.
- Copied `PLAN.md` and `AGENTS.md` into the repo root so the source of truth ships with the code.

## Remaining

- Phase 1: Prisma schema and migration, argon2id auth (register/login/refresh/logout), `/me`,
  refresh-token rotation, user-scoped repositories, isolation tests.
- Phase 2 onwards per `PLAN.md` section 10.

## Known problems

- Docker is missing locally, so the PostgreSQL container is unverified.
- The mobile app has not run on a real device or emulator yet; only the production Android bundle
  was generated. Device checks belong to Phases 4 and 5.
- `pnpm install` warns that `@react-native/community-cli-plugin@0.88.2` expects
  `@react-native/metro-config@0.88.2` but found `0.89.0`. Bundling works, but Phase 4 must confirm
  the Metro toolchain on a device.
- No database connection exists yet by design (Phase 1).
- Python 3.8 is the default `python` on this machine; use `py -3.13` for `services/ocr`.
- PaddleOCR wheels on Python 3.13/3.14 and Windows are unverified; Phase 3 must confirm the
  supported Python version before pinning the OCR image.
- `apps/api` reads `.env` from the repo root only in development; production must inject variables.
