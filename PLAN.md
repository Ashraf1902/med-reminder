# PLAN: Smart Medication Recognition & Reminder

## 1. Goal
A user photographs a medicine box or prescription. The app reads the text with OCR, splits it into fields, and the user checks and fixes them. The user then sets a schedule, gets reminders, and records doses as taken. A web dashboard manages medicines and shows taken and missed doses.

### Required by the assignment
| # | Requirement | Where |
|---|---|---|
| R1 | Take or upload a photo of a medicine box or prescription | Mobile |
| R2 | Show the text the app found | Mobile |
| R3 | OCR output split into fields (name, strength, ...) | API + OCR |
| R4 | User confirms and can fix everything before saving | Mobile + API |
| R5 | Enter a schedule | Mobile |
| R6 | Medicine list | Mobile |
| R7 | Notifications | Mobile |
| R8 | Reminder history | Mobile |
| R9 | Manage medicines | Web |
| R10 | Show taken / missed reminders | Web |
| R11 | Only empty/sample boxes and made-up prescriptions | All data |

### Out of scope
Dosing advice, drug interaction checks, handwriting recognition, pharmacy integration, caregiver accounts, payments, chatbot.

## 2. Safety and privacy rules (never break these)
1. OCR output is a draft. A medicine is created only by an explicit user confirmation.
2. Never guess a schedule or dose. The user enters it.
3. Show the raw OCR text and the photo next to the editable fields.
4. Low-confidence or empty fields are highlighted and left for the user to fill.
5. The app shows "Check the box or ask your pharmacist. This app can make mistakes."
6. No real patient data in code, tests, seeds, screenshots or demos.
7. Never log OCR text, medicine names, passwords or tokens.
8. Delete uploaded photos after confirmation, and unconfirmed scans after 24 hours.

## 3. Architecture
```
Mobile (Expo) ──┐
                ├── HTTPS ── API (NestJS) ── PostgreSQL
Web (Next.js) ──┘               │
                                └── OCR service (FastAPI + PaddleOCR, private network)
```
| Part | Choice |
|---|---|
| Repo | pnpm workspaces monorepo |
| Language | TypeScript strict; Python for OCR |
| Mobile | Expo SDK 58, Expo Router, TanStack Query, expo-notifications, expo-image-picker, expo-secure-store, expo-sqlite |
| Web | Next.js 16 (latest patched release), Tailwind |
| API | NestJS, REST, OpenAPI |
| DB | PostgreSQL, Prisma 7 |
| Validation | Zod schemas shared in `packages/shared` |
| OCR | Self-hosted PaddleOCR, so photos go to no third party |
| Tests | Vitest or Jest, pytest, Playwright (web), Maestro (mobile) |
| Ops | Docker Compose, GitHub Actions |

Before installing anything, check the current official docs for compatible versions and commit the lockfile.

```
apps/mobile   apps/web   apps/api
services/ocr
packages/shared          (Zod schemas, types, API client)
infra/                   (compose files, reverse proxy)
docs/
```

## 4. Data model
- **User**: id, email (unique), passwordHash (argon2id), name, timezone (IANA), createdAt
- **RefreshToken**: id, userId, tokenHash, expiresAt, revokedAt
- **Scan**: id, userId, imageKey, status (PROCESSING, READY, FAILED, CONFIRMED), rawText, fields (JSON with confidence), createdAt, expiresAt
- **Medicine**: id, userId, name, strength, form, notes, active, createdAt, updatedAt, deletedAt
- **Schedule**: id, medicineId, timesOfDay (local "HH:mm"), daysOfWeek, startDate, endDate?, doseText (typed by user)
- **DoseEvent**: id, userId, medicineId, scheduleId, scheduledAt (UTC), status (PENDING, TAKEN, MISSED), takenAt?, updatedAt; unique(scheduleId, scheduledAt)

Every query is scoped by the logged-in userId.

## 5. API (`/api/v1`)
| Method and path | Purpose |
|---|---|
| POST /auth/register, /auth/login, /auth/refresh, /auth/logout | Accounts |
| GET, PATCH, DELETE /me | Profile, delete account and all data |
| POST /scans | Upload photo (JPEG/PNG, max 8 MB) |
| GET /scans/:id | Raw text and suggested fields |
| POST /scans/:id/confirm | Body holds the user-checked fields; creates the medicine |
| GET, POST /medicines; GET, PATCH, DELETE /medicines/:id | Manage (POST is manual entry) |
| PUT /medicines/:id/schedule | Set schedule |
| GET /doses?from&to&status | History |
| POST /doses/:id/take, /doses/:id/undo | Record; idempotent |
| GET /stats/adherence?from&to | Taken and missed counts |
| GET /health, /ready | Monitoring |

One error shape everywhere: `{ code, message, details? }`. Paginate lists.

## 6. OCR and field extraction
1. Validate the real file type, strip EXIF, fix rotation, resize.
2. PaddleOCR returns lines with boxes and confidence.
3. Extract fields with deterministic rules:
   - strength: numbers with mg, mcg, µg, g, ml, IU, %, including forms like `250 mg/5 ml`
   - form: tablet, capsule, syrup, drops, cream, injection
   - name: rank lines by text height and position; skip manufacturer, batch and expiry lines
4. A prescription can return several medicine candidates; the user confirms each one.
5. Timeouts and failures lead to "Type it manually", never a dead end.

Version 1 reads printed English text. Arabic is a later stretch goal and needs its own model and test set.

**Evaluation:** at least 30 photos of sample boxes and made-up prescriptions with expected values, including blur, glare and tilt. A script reports accuracy for name and strength. Record the results in `docs/ocr-evaluation.md`.

## 7. Reminders
- The API generates DoseEvents 14 days ahead, using the user's timezone. A job extends them daily.
- Store schedule times as local time and convert per date, so daylight saving changes (Egypt has them) stay correct.
- The phone uses **local notifications**, so reminders work offline.
- iOS keeps at most 64 pending local notifications per app. Schedule the nearest 60, merge doses at the same minute, and refill on app open, after any change and after sync. Tell the user to open the app if the queue is running out.
- Notification actions: "Taken" and "Open". Lock-screen text does not show the medicine name by default.
- A PENDING dose becomes MISSED 2 hours after its time (configurable).
- Offline "Taken" actions are queued in SQLite and synced later. A synced take with a valid takenAt overrides MISSED.
- Editing or deleting a schedule removes future PENDING doses only. History stays.
- If notification permission is denied, show a clear warning with a link to settings.
- Test on real Android and iOS devices: reboot, app closed, battery saver, timezone change. Check the Expo docs for Android exact-alarm permission.

## 8. Screens
**Mobile:** Register/Login, Today, Scan (camera or gallery), Review and confirm, Schedule, Medicines, Medicine detail, History, Settings.

**Web:** Login, Overview (today, adherence for 7 and 30 days), Medicines (add, edit, delete, schedule), History (filters by date, medicine, status), Settings.

Every screen has loading, empty, error and offline states. Use large text, high contrast, screen reader labels, and never colour alone to show status.

## 9. Production requirements
- Security: rate limits on auth and uploads, short access tokens (15 min), rotating refresh tokens, httpOnly Secure cookies on web with CSRF protection, strict CORS, security headers, upload limits, secrets only in environment variables, dependency audit in CI.
- Reliability: health checks, request IDs, structured logs, error tracking with personal data scrubbed, graceful shutdown, database migrations, daily backup with a tested restore.
- Deployment: Docker images, production compose file, HTTPS reverse proxy, separate dev and production settings, rollback steps. Mobile builds with EAS (preview and production profiles).
- CI on every pull request: lint, typecheck, unit and integration tests, build. Protect `main`.

## 10. Phases
Do one phase at a time. A phase is done only when its check passes.

| Phase | Work | Done when |
|---|---|---|
| 0 Setup | Monorepo, linting, compose with PostgreSQL, CI, `.env.example`, README | Fresh clone installs, starts and passes CI |
| 1 Data and auth | Prisma schema, migrations, auth, user isolation | Tests prove user A cannot read user B's data |
| 2 Medicines and schedules | CRUD, dose generation, missed job | Tests cover DST, end dates, no duplicate doses |
| 3 OCR | OCR service, upload, extraction, confirm endpoint, evaluation | No medicine exists without confirm; accuracy report written |
| 4 Mobile core | Auth, scan, review, schedule, list | Full flow works on a real phone (R1-R6) |
| 5 Reminders | Notifications, history, offline queue | Device tests in section 7 pass (R7, R8) |
| 6 Web | Dashboard screens | Playwright flow passes (R9, R10) |
| 7 Hardening | Security, accessibility, errors, logging | Section 9 checklist passes |
| 8 Release | Deploy, backups, EAS build, demo seed, docs | A new person can run it from the README |

## 11. Final acceptance test
Register, scan a sample box, correct one field, confirm, set a reminder 2 minutes ahead, receive it, mark it taken, see it on the web. Set another, ignore it, and see it marked missed (use a short grace period in the demo setting).

## 12. Documents to deliver
README, architecture diagram, ER diagram, API docs (OpenAPI), OCR evaluation, test report, deployment guide, user guide, known limits.
