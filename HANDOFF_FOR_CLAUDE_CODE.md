# Handoff

The Day-2 checklist that was here is finished, apart from the steps that need live accounts. The old text described folders that no longer exist (`dashboard/`, `services/`, `n8n-workflows/`).

| Read | For |
| :--- | :--- |
| `PROJECT_STATUS_AND_PLAN.md` | Product rules, current state, what is left. Start here. |
| `docs/API_CONTRACT.md` | Routes, login, service token, automation calls |
| `DESIGN.md`, `PRODUCT.md` | How the dashboard must look and read |
| `database/README.md` | Tables, changing the schema, backup, going live |
| `workflows/README.md` | n8n import, tests, webhooks |

## Checklist status

| Step | Status |
| :--- | :--- |
| 1. FFmpeg and `.env` | Done. `ANTHROPIC_API_KEY` still empty. |
| 2. Postgres, n8n, import workflows | Done |
| 3. Public media storage | Code done, needs `S3_*` values to run |
| 4. Backend API and `ApiRepository` | Done |
| 5. Meta, WhatsApp, TikTok | Requests written per project, never run live: needs credentials and an HTTPS tunnel. TikTok token renewal and the dashboard connect button are done (2026-12-08). |
| 6. `DEMO_MODE=false` live test | Waiting for step 5. `npm run golive:check`, then `npm run golive:reset -- --yes` deletes the demo data. |

## Things that are easy to get wrong

- Login is `OWNER_EMAIL` / `OWNER_PASSWORD` from `.env`. The old `demo-command-2026` password works only in browser demo mode.
- `VITE_DEMO_MODE` is baked in at build time: rebuild the frontend container after changing it.
- Prices come only from `projects.public_price_summary`. Never write one in a prompt, template or workflow.
- `backend/sql/*`, `backend/src/repo/domain.ts` and `seasons.ts` are copies made by `backend/sql/sync.mjs`. Edit the originals.
- Other projects run containers on this machine. Only touch `growth-command-*`.
- The dashboard is Arabic only. A new owner-facing `HttpError` gets `{ ar: '...' }` in Egyptian colloquial, without the banned words in `DESIGN.md`.
- n8n never reads a TikTok token from the environment: it calls `GET /api/integrations/tiktok/token`.
- If Docker Desktop crashes at start with "dockerInference ... cannot be accessed", rename `%LOCALAPPDATA%\Docker\run` and start it again. Never "Reset to factory defaults": it deletes the database volume.
