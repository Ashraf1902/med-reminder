# Med Reminder

Smart medication recognition and reminders. Photograph a medicine box or prescription, check the
text the app read, set a schedule and record doses as taken. A web dashboard shows taken and missed
doses.

> Check the box or ask your pharmacist. This app can make mistakes.

This repository follows [`PLAN.md`](./PLAN.md) as the source of truth for scope, architecture and
phases, and [`AGENTS.md`](./AGENTS.md) for working rules. Read `docs/progress.md` before starting a
session.

## Status

Phase 1 (data and auth) is complete. Accounts, sessions, profiles and user-scoped data access
exist; product features (medicines, scans, reminders) start in Phase 2.

| Phase | State |
|---|---|
| 0 Setup | Done |
| 1 Data and auth | Done |
| 2 Medicines and schedules | Not started |
| 3 OCR | Not started |
| 4 Mobile core | Not started |
| 5 Reminders | Not started |
| 6 Web | Not started |
| 7 Hardening | Not started |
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

# 5. Run
pnpm dev          # API on :4000 and web on :3000
pnpm dev:mobile   # Expo dev server on :8081

# 6. Verify everything the way CI does
pnpm verify
```

`docker compose` creates two databases on the first start: `med` (development) and `med_test`
(tests). The API tests refuse to run against a database whose name does not contain `test`.

### Auth API

| Method and path | Body | Response |
|---|---|---|
| `POST /api/v1/auth/register` | `email, password, name, timezone` | `201` `{ user, tokens }` |
| `POST /api/v1/auth/login` | `email, password` | `200` `{ user, tokens }` |
| `POST /api/v1/auth/refresh` | `refreshToken` | `200` `{ user, tokens }`, rotates the token |
| `POST /api/v1/auth/logout` | `refreshToken` | `204` |
| `GET /api/v1/me` | — | `200` `{ id, email, name, timezone, createdAt }` |
| `PATCH /api/v1/me` | `name?, timezone?, currentPassword?, newPassword?` | `200` user |
| `DELETE /api/v1/me` | — | `204`, deletes the account and all its data |

`tokens` is `{ accessToken, refreshToken, tokenType: "Bearer", expiresIn }`. Access tokens are
short-lived HS256 JWTs; refresh tokens are opaque, stored only as SHA-256 hashes, and rotated on
every refresh. Replaying a rotated token revokes every session for that user.

```bash
curl -X POST http://localhost:4000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"a-long-password","name":"You","timezone":"Africa/Cairo"}'

curl http://localhost:4000/api/v1/me -H "Authorization: Bearer <accessToken>"
```

Health checks:

- API: <http://localhost:4000/api/v1/health>
- OCR (after starting `services/ocr`): <http://localhost:8000/health>
- Web: <http://localhost:3000>

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install all workspaces (lockfile is committed) |
| `pnpm dev` | Run API and web together |
| `pnpm dev:api` / `pnpm dev:web` / `pnpm dev:mobile` | Run one app |
| `pnpm lint` | ESLint over the repo |
| `pnpm typecheck` | `tsc --noEmit` in every workspace |
| `pnpm test` | Vitest in every workspace |
| `pnpm build` | Build every workspace in dependency order |
| `pnpm format` / `pnpm format:check` | Prettier write / check |
| `pnpm verify` | lint + typecheck + test + build (what CI runs) |
| `python -m pytest -q` in `services/ocr` | OCR service tests |

## Layout

```
apps/api        NestJS REST API (/api/v1)
apps/web        Next.js dashboard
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
- Photos are deleted after confirmation, and unconfirmed scans after 24 hours.

## Troubleshooting

- **`pnpm: command not found`** — run `corepack enable pnpm`, or `npm install -g pnpm@10.34.10`.
- **Port already in use** — set `API_PORT` in `.env`, or stop the other process.
- **Expo cannot resolve `@med/shared`** — run `pnpm install` from the repo root; the workspace
  package is linked through pnpm, not copied.
