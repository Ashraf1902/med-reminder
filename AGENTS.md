# Project rules

Medication recognition and reminder system. Read `PLAN.md` before any work. It is the source of truth.

## How to work
- Do one phase from PLAN.md section 10 at a time. Stop at the end and report.
- Before coding a phase, list the files you will create or change.
- Keep `docs/progress.md` updated: done, remaining, decisions, known problems. Read it at the start of each session.
- Check official docs before using a library API. Do not rely on memory for Expo, Next.js or Prisma versions.
- Ask before changing the stack, the data model or anything in "Out of scope".
- Small commits with clear messages.

## Code
- TypeScript strict, no `any` without a comment explaining why.
- Validate all input with Zod schemas from `packages/shared`.
- Business logic lives in services, not controllers or UI components.
- Every feature includes tests for success, failure and unauthorised access.

## Never
- Save a medicine from OCR without user confirmation.
- Invent a dose or schedule.
- Use real patient data.
- Log personal or medical data, or commit secrets.
- Skip, delete or weaken a test to make it pass.
- Say something works unless you ran it. Show the command and result.

## Commands
Run from the repo root unless stated otherwise. Full list in `README.md`.

```bash
pnpm install                 # install all workspaces (commit pnpm-lock.yaml)
pnpm dev                     # API :4000 + web :3000
pnpm dev:api                 # API only
pnpm dev:web                 # web only
pnpm dev:mobile              # Expo dev server
pnpm lint                    # ESLint
pnpm typecheck               # tsc --noEmit in every workspace
pnpm test                    # Vitest in every workspace
pnpm build                   # build every workspace in dependency order
pnpm format                  # Prettier write
pnpm verify                  # lint + typecheck + test + build (same as CI)
docker compose -f infra/docker-compose.yml up -d
cd services/ocr && py -3.13 -m pytest -q
```

Node 22.13+, pnpm 10.34.10, Python 3.11+ (use `py -3.13` on this machine).
