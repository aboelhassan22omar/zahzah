# زهزه database (PostgreSQL 16)

| File | What it does | Re-running |
|---|---|---|
| `schema.sql` | All 14 tables, constraints and indexes; also upgrades older databases in place | Safe at any time |
| `seed.sql` | Demo content for Pocket Pager and Nile Roast Coffee | Runs once per database, then does nothing |

Tables: `owner_profile`, `projects`, `daily_analytics_snapshots`, `content_posts`, `paid_ad_campaigns`, `whatsapp_leads`, `automation_runs`, `notifications`, `competitors`, `weekly_reports`, `workflow_settings`, `data_migrations`, `integration_tokens` (TikTok, encrypted), `media_buyer_actions`.

## How it is applied

The backend applies `schema.sql` every time it starts, and `seed.sql` when `DEMO_MODE=true`. After changing either file, rebuild the backend:

```bash
docker compose up -d --build --no-deps backend
```

The Docker build only sees `/backend`, so it uses copies in `backend/sql/`. `npm run sync` in `/backend` refreshes them; it also runs by itself before `dev`, `build`, `typecheck` and `test:api`. **Run it before building the image.** Edit the files here, never the copies.

The seed records `demo-seed-v2` in `data_migrations`. Rows you edit or delete afterwards stay that way. On a database with the first demo data (fixed ids), it replaces those demo rows once and leaves all other rows alone.

Product prices are defined only in `projects.public_price_summary`.

## Connecting

The compose service is `database`, the container is `growth-command-database`. From this computer it is on port `POSTGRES_PORT` (default 5433; this PC uses 5434 because a Windows PostgreSQL holds 5433). `DATABASE_URL` in `.env` must use the same port.

```bash
docker compose exec database psql -U postgres -d growth_command
```

## Backup and restore

```bash
docker compose exec -T database pg_dump -U postgres growth_command > backup.sql

# Restore into a new, empty database
docker compose exec database createdb -U postgres growth_restored
docker compose exec -T database psql -U postgres -d growth_restored < backup.sql
```

`docker compose down -v` **deletes all data**, including the n8n volume. Take a backup first.

## Going live

Remove the demo content before setting `DEMO_MODE=false`: approved demo posts in the queue would otherwise be published for real. From the project root:

```bash
npm run golive:reset              # shows what would be deleted, changes nothing
npm run golive:reset -- --yes     # backs up to backups/, then deletes it
```

It keeps the owner, the projects with their price, phones and pages, and the automation switches, and deletes posts, customers, ads, numbers, reports, competitors, alerts and the run log. `--drop-sample` also deletes Nile Roast Coffee. It runs once per database (`go-live-reset` in `data_migrations`) and refuses when `DEMO_MODE=false`. `npm run golive:check` then lists anything else still missing. Deleting a project row also deletes its posts, leads, campaigns and reports.

## Using Supabase instead

Run `schema.sql` in the SQL editor and set `DATABASE_URL` for the backend to the connection string. `docker-compose.yml` sets `DATABASE_URL` to the local container, so change it there too. Use the direct or session-mode connection (port 5432): the startup migration holds a session lock, which the transaction pooler (port 6543) does not support.

## Tests

`npm run test:api` in `/backend` creates and drops its own database, `growth_command_test`. It never touches `growth_command`.
