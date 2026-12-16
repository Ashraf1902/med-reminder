# Med Reminder

Smart medication recognition and reminders. Photograph a medicine box or prescription, check the
text the app read, set a schedule, and record doses as taken. A web dashboard shows taken and missed
doses.

> Check the box or ask your pharmacist. This app can make mistakes.

This repository follows [`PLAN.md`](./PLAN.md) as the source of truth for scope, architecture and
phases, and [`AGENTS.md`](./AGENTS.md) for working rules. Read `docs/progress.md` before starting a
session.

## Current deployment state

The backend and dashboard are implemented. This machine currently runs the production Compose stack
behind an **ngrok** public HTTPS tunnel:

- Public API / dashboard origin: `https://emcee-wow-angelic.ngrok-free.dev`
- API base used by the mobile app: `https://emcee-wow-angelic.ngrok-free.dev/api/v1`
- Local Caddy entry point: `http://127.0.0.1:18080`
- ngrok command on the hosting PC: `ngrok http 18080`

ngrok URLs are temporary session URLs. If ngrok is restarted, the `https://*.ngrok-free.dev` URL can
change. The app embeds its API URL at build time, so a new ngrok hostname requires a new EAS APK.
The PC hosting Docker/Caddy and ngrok must stay on while the app is used.

A direct Tailscale Funnel URL was tried first (`https://mahmoud.tail3c0dc5.ts.net/api/v1`) but TLS
was unreliable from the target devices, so the mobile config was changed to ngrok.

## Status

All eight phases are implemented in the repository. Tests, builds, the web Playwright flow, OCR
evaluation, backup/restore drill, production Compose config, local production stack, and EAS Android
preview builds have been run; see [`docs/test-report.md`](./docs/test-report.md) and
[`docs/progress.md`](./docs/progress.md).

Open gates at the time of writing:

- The current ngrok tunnel is a temporary hosting path, not a permanent cloud deployment.
- Android sign-in and dashboard use over ngrok worked on the test phone.
- **Camera and gallery photo upload on the physical phone are still failing** with “Photo not sent”.
  Camera fails immediately when opening the camera; gallery fails after choosing a photo with
  “Can't reach the server”. Do not claim scanning works on the phone until this is fixed and
  retested. Manual entry and web upload are verified separately.
- Notification delivery on a physical device, reboot/battery-saver/timezone cases, iOS device
  testing, and store submission remain open.

| Phase | State |
|---|---|
| 0 Setup | Done |
| 1 Data and auth | Done |
| 2 Medicines and schedules | Done |
| 3 OCR | Done |
| 4 Mobile core | Done in code; physical-phone scan gate open |
| 5 Reminders | Done in code; physical-device gate open |
| 6 Web | Done (Playwright R9/R10 pass) |
| 7 Hardening | Done |
| 8 Release | Done in repo; permanent host and device gates open |

## Requirements

- Node.js 22.13 or newer (`.nvmrc` pins 22). Use `corepack enable pnpm`.
- pnpm 10.34.10 via Corepack (or `npm install -g pnpm@10.34.10`).
- Python 3.11 or newer for `services/ocr`; use `py -3.13` on this machine.
- Docker with Compose v2 for PostgreSQL and the production stack.
- Android Studio / Xcode for emulators, or a physical device for EAS builds.
- An Expo account for EAS builds (`npx eas-cli login`).
- ngrok (`ngrok http 18080`) only for the current temporary public mobile path.

## Fresh PC setup with OpenCode

OpenCode is the coding agent used to run the commands here. On a new PC:

1. Install Git, Node.js 22+, pnpm via Corepack, Python 3.13, Docker Desktop, and ngrok.
2. Clone the repo:
   ```powershell
   git clone https://github.com/Ashraf1902/med-reminder.git
   cd med-reminder
   ```
3. Open the cloned `med-reminder` folder in OpenCode.
4. In OpenCode, ask it to read `README.md`, `PLAN.md`, `AGENTS.md`, and `docs/progress.md` first.
5. Let OpenCode run the setup commands from this README and report exact command results. It should
   not mark tests as passed unless they were actually run.
6. Never commit `.env`, `infra/.env.production`, or any secret. Copy the `.example` files locally and
   fill in secrets only on the machine that runs the stack.

## Local development

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Local environment files
cp .env.example .env
cp apps/web/.env.example apps/web/.env.local
cp apps/mobile/.env.example apps/mobile/.env

# 3. PostgreSQL (Docker)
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

# 8. Browser flow for the dashboard (R9, R10), first run only
pnpm --filter @med/web test:e2e:install
pnpm test:e2e
```

`pnpm test:e2e` expects PostgreSQL and the root `.env`. It uses `E2E_API_URL` (default
`http://localhost:4000/api/v1`) and `E2E_WEB_URL` (default `http://localhost:3000`). It registers a
throwaway account and deletes it at the end.

`docker compose` creates two databases on first start: `med` (development) and `med_test` (tests).
The API tests refuse to run against a database whose name does not contain `test`.

### Health checks

- API liveness: <http://localhost:4000/api/v1/health>
- API readiness: <http://localhost:4000/api/v1/health/ready>
- OCR: <http://localhost:8000/health>
- Web: <http://localhost:3000>
- Expo web: <http://localhost:8081> (press `w` after `pnpm dev:mobile`)
- Production local stack through Caddy: <http://127.0.0.1:18080/api/v1/health>

## Production stack behind ngrok

The current host uses the production Compose file with Caddy bound to loopback, and ngrok publishes
that port:

```bash
# Windows / this PC
ngrok http 18080
```

Keep the ngrok terminal open. The forwarding line shows the current public URL, for example:

```text
Forwarding  https://emcee-wow-angelic.ngrok-free.dev -> http://localhost:18080
```

From the repo root:

```bash
cp infra/.env.production.example infra/.env.production   # first time; fill values
docker compose --env-file infra/.env.production -f infra/docker-compose.prod.yml up -d --build
```

Set `DOMAIN` and `WEB_ORIGIN` in `infra/.env.production` to the current ngrok hostname, then rebuild
the web image because `NEXT_PUBLIC_API_URL` is baked into the browser bundle:

```bash
docker compose --env-file infra/.env.production -f infra/docker-compose.prod.yml build web
docker compose --env-file infra/.env.production -f infra/docker-compose.prod.yml up -d web
```

Verify:

```bash
curl.exe -sS http://127.0.0.1:18080/api/v1/health
curl.exe -sS https://<current-ngrok-host>/api/v1/health
```

The full host runbook, backup/restore commands, rollback steps and old direct-HTTPS notes are in
[`docs/deployment.md`](./docs/deployment.md).

## Accounts and test data

There are no hardcoded app credentials. Create your own account in the app’s Register screen, or use
the demo seed on a stack you control:

```bash
docker compose --env-file infra/.env.production -f infra/docker-compose.prod.yml \
  exec -e DEMO_EMAIL=demo@example.com -e DEMO_PASSWORD='a-long-demo-password' \
  -e DEMO_TIMEZONE=Africa/Cairo -e DEMO_SEED_ALLOW=true \
  api node dist/scripts/seed-demo.js
```

The seed recreates only the demo account and refuses short passwords. Never use real patient data.

## Install the Android app

The app is built with EAS. Preview builds are internal APKs; install the APK on a device. Expo build
dashboard links can require the correct Expo account, so do not rely on them as public download pages.

### Build a new APK

The API URL is embedded at build time. The current `apps/mobile/app.json` and `apps/mobile/eas.json`
use:

```text
https://emcee-wow-angelic.ngrok-free.dev/api/v1
```

If ngrok gives you a different URL, update both files first and commit the change. Then:

```powershell
cd "C:\Users\Mahmoud Ashraf\Documents\Default Project\med-reminder\apps\mobile"
npx eas-cli login
npx eas-cli build --profile preview --platform android --clear-cache
```

After a successful build, download the APK:

```powershell
npx eas-cli build:download --build-id <build-id>
```

Copy the downloaded `.apk` to the phone (USB file transfer, Drive, etc.), allow installation from
unknown sources when Android asks, and install it.

An APK from a previous build was downloaded locally as:

```text
apps/mobile/med-reminder-preview.apk
```

That file is a build artifact, not source code; it is ignored by Git. Rebuild whenever the API URL or
mobile code changes.

### Using the app

1. Keep the PC on, Docker/Caddy running, and ngrok online.
2. In phone Chrome, open `https://<current-ngrok-host>/api/v1/health` once. If ngrok shows a warning
   page, tap through it. It should show JSON like `{"status":"ok",...}`.
3. Open Med Reminder, register or sign in.
4. Use manual entry if camera/gallery upload is not working yet on the device.

Permissions to check in Android Settings → Apps → Med Reminder → Permissions:

- Camera
- Photos and videos / Files and media
- Notifications
- Alarm and reminders / exact alarms (Android 12+)

Known current problem: camera fails immediately when opening it, and gallery upload fails after
choosing a photo. See the status section above and `docs/known-limits.md`.

## API

The API lives under `/api/v1`. Error shape is `{ code, message, details?, requestId }`.

### Auth

| Method and path | Purpose |
|---|---|
| `POST /auth/register` | Create account, returns bearer tokens |
| `POST /auth/login` | Sign in, returns bearer tokens |
| `POST /auth/refresh` | Rotate refresh token |
| `POST /auth/logout` | Revoke the presented refresh token |
| `POST /auth/web/login` | Browser login, sets httpOnly cookies |
| `POST /auth/web/refresh` | Browser refresh with CSRF token |
| `POST /auth/web/logout` | Browser logout with CSRF token |
| `GET/PATCH/DELETE /me` | Profile and account deletion |

Mobile uses bearer tokens. The web dashboard uses httpOnly cookies plus double-submit CSRF and an
allowed `Origin`.

### Medicines, doses and scans

| Method and path | Purpose |
|---|---|
| `GET/POST /medicines` | List or manually add medicine |
| `GET/PATCH/DELETE /medicines/:id` | Manage one medicine |
| `PUT /medicines/:id/schedule` | Create/replace schedule |
| `GET /doses` | History with `from`, `to`, `status`, `medicineId` |
| `POST /doses/:id/take`, `POST /doses/:id/undo` | Record doses |
| `GET /stats/adherence` | Taken/missed/pending counts |
| `POST /scans` | Upload JPEG/PNG up to 8 MB |
| `GET /scans/:id` | OCR text and suggested fields |
| `GET /scans/:id/image` | Private normalized image |
| `POST /scans/:id/confirm` | Save user-checked fields as medicine |
| `GET /health`, `GET /health/ready` | Monitoring |

Full OpenAPI contract: [`docs/openapi.yaml`](./docs/openapi.yaml).

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install all workspaces |
| `pnpm dev` | Run API and web together |
| `pnpm dev:api` / `pnpm dev:web` / `pnpm dev:mobile` | Run one app |
| `pnpm lint` | ESLint over the repo |
| `pnpm typecheck` | `tsc --noEmit` in every workspace |
| `pnpm test` | Vitest in every workspace |
| `pnpm test:e2e` | Playwright dashboard flow |
| `pnpm --filter @med/web test:e2e:install` | Install Chromium for Playwright |
| `pnpm build` | Build every workspace in dependency order |
| `pnpm format` / `pnpm format:check` | Prettier write / check |
| `pnpm audit --prod --audit-level high` | Dependency audit |
| `pnpm verify` | lint + typecheck + test + build |
| `pnpm --filter @med/api demo:seed` | Recreate demo account |
| `py -3.13 -m pytest -q` in `services/ocr` | OCR tests |
| `docker compose ... -f infra/docker-compose.prod.yml up -d --build` | Production stack |

## Repository layout

```text
apps/api        NestJS REST API (/api/v1)
apps/web        Next.js dashboard + Playwright flow
apps/mobile     Expo app (Expo Router)
packages/shared Zod schemas, shared types, API client
services/ocr    FastAPI + PaddleOCR service
infra/          Local/production Compose, Caddy, backup/restore
docs/           OpenAPI, architecture, deployment, user guide, test report, limits
```

## Documents

| Document | Contents |
|---|---|
| [`docs/architecture.md`](./docs/architecture.md) | System, auth, scan, reminder and deployment diagrams; ER model |
| [`docs/openapi.yaml`](./docs/openapi.yaml) | OpenAPI 3.1 contract |
| [`docs/deployment.md`](./docs/deployment.md) | Host setup, configuration, operations, backups, rollback, EAS |
| [`docs/user-guide.md`](./docs/user-guide.md) | Patient-facing use of the phone app and dashboard |
| [`docs/test-report.md`](./docs/test-report.md) | Automated suites, e2e, OCR and release evidence |
| [`docs/known-limits.md`](./docs/known-limits.md) | Open gates, limits, first-run checklist |
| [`docs/ocr-evaluation.md`](./docs/ocr-evaluation.md) | Synthetic OCR accuracy report |
| [`docs/progress.md`](./docs/progress.md) | Phase-by-phase decisions and remaining work |

## Safety and privacy rules

- Every database query is scoped to the logged-in user.
- A medicine is created from a scan only after explicit user confirmation.
- Schedules and doses are typed by the user; the app never guesses them.
- No real patient data in code, tests, seeds, screenshots or demos.
- OCR text, medicine names, passwords and tokens are never logged.
- Lock-screen reminders hide the medicine name unless the user opts in.
- Offline dose actions keep only the dose id and tap time on the device.
- Photos are deleted after confirmation, and unconfirmed scans after 24 hours.

## Troubleshooting

- **`pnpm: command not found`** — run `corepack enable pnpm`, or install pnpm 10.34.10 globally.
- **Port already in use** — set `API_PORT` in `.env`, or stop the other process.
- **Playwright cannot reach the API** — set `E2E_API_URL` to the running API and allow the web origin
  in `WEB_ORIGIN`.
- **Expo cannot resolve `@med/shared`** — run `pnpm install` from the repo root.
- **ngrok URL changed** — update `apps/mobile/app.json` and `apps/mobile/eas.json`, then rebuild the
  APK. Also update `DOMAIN`/`WEB_ORIGIN` and rebuild the web image.
- **ngrok warning page in browser** — open the origin in Chrome once and tap through it; app requests
  include `ngrok-skip-browser-warning`.
- **Scan returns `FAILED` with no fields** — check `OCR_SERVICE_URL` and that the OCR service is
  running; the app should offer manual entry rather than block the user.
- **Camera/gallery upload fails on the phone** — current known issue. Check permissions first, then
  record the exact error and device/network state; do not mark it fixed until retested.
