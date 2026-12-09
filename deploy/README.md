# Production: zahzah.aurexis.cc

Same server and the same kind of pipeline as SuperAgent: `13.140.153.131`, everything in `/opt/zahzah`,
only the host nginx is public (ports 4810 and 4811 listen on 127.0.0.1).

## The pipeline (`.github/workflows/deploy.yml`, on every push to `main`)

| Stage | What happens |
|---|---|
| 1 CI | Every check of a pull request (`ci.yml`): lockfiles, typecheck, tests, API tests on Postgres, n8n workflows, compose and nginx config, container builds |
| 2 Changes | What changed since the last deploy (tag `production-deployed`) |
| CD | Only the changed images are published to ghcr.io (private) |
| 3 Approval | An issue opens on GitHub. Comment **approve** to deploy, **deny** to cancel. Waits 6 hours at most |
| 3 Deploy | `deploy-environment.yml`: copies the files, runs `deploy/scripts/deploy.sh` on the server, checks the site from outside |
| 4 Record | Moves the `production-deployed` tag to this commit |

A failed release puts the previous images back by itself. To redeploy everything by hand:
Actions > Production pipeline > Run workflow > tick "Rebuild and redeploy everything".

The repository is private on the free plan, where GitHub has no "Required reviewers" button on an
environment, so the approval is an issue comment instead (it works from the phone app too).

## Secrets (Settings > Environments > production > Secrets)

| Secret | |
|---|---|
| `DEPLOY_PASSWORD` | The root password of the server, the same one SuperAgent uses. Required |
| `PROD_ENV_FILE` | The app's settings (`deploy/app.env.example`). Only read on the first deploy |
| `LETSENCRYPT_EMAIL` | Optional: certificate expiry notices |
| `DEPLOY_KNOWN_HOSTS` | Optional: the server's host key; scanned on each run otherwise |

`PROD_ENV_FILE` can simply be the laptop's `.env`: the deploy drops its local addresses, ports and
database settings and writes the production ones. That keeps the same login password:

```powershell
gh secret set PROD_ENV_FILE --env production -R aboelhassan22omar/zahzah --body (Get-Content .env -Raw)
```

## What the server keeps

- `.env.internal`: database, session, service and n8n secrets, made on the first deploy, never changed.
- `.env.app`: the app's settings, written once from `PROD_ENV_FILE`. To change a key or the password
  later, edit it on the server and redeploy (or delete it and update `PROD_ENV_FILE`):
  `ssh root@13.140.153.131 'nano /opt/zahzah/.env.app'`.
- `.env`: rebuilt from both on every deploy, with `DEMO_MODE=false` always.

## Day to day

- **Change what the bot knows**: edit `brain/<project>.md`, push. No image rebuild.
- **n8n editor** (the first visit creates its owner account):
  `ssh -L 5678:127.0.0.1:4811 root@13.140.153.131`, then open http://localhost:5678.
- **Logs**: `ssh root@13.140.153.131 'cd /opt/zahzah && docker compose -f docker-compose.prod.yml logs -f backend'`
- **Backup**: `ssh root@13.140.153.131 'docker exec zahzah-database pg_dump -U postgres growth_command' > zahzah-backup.sql`

## Meta webhooks

- WhatsApp: `https://zahzah.aurexis.cc/webhook/whatsapp`
- Page comments: `https://zahzah.aurexis.cc/webhook/social-comments`
- Messenger and Instagram messages: `https://zahzah.aurexis.cc/webhook/messenger`

Every other n8n path answers 404 from outside.
