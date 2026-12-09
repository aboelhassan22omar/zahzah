# Production: zahzah.aurexis.cc

Pipeline: `.github/workflows/deploy.yml` (push to `main` = CI, images, deploy, smoke test).
On the server everything lives in `/opt/zahzah`; only the host nginx is public.

## One-time setup

1. **Server.** At least 2 GB of RAM (database + backend with FFmpeg + n8n), Docker with the compose
   plugin, and nginx on the host owning ports 80/443 (like the server of `superagent.aurexis.cc`).
   The SSH user needs `sudo` without a password and must be in the `docker` group.
   The 1 GB server of `aurexis.cc` is too small: it would take AUREXIS down with it.
2. **DNS.** An `A` record `zahzah` -> the server's IP, in the `aurexis.cc` zone.
3. **GitHub** (repository Settings > Environments > `production`):
   - Variables: `SSH_HOST` (server IP), `SSH_USER` (for example `ubuntu`).
   - Secrets: `SSH_PRIVATE_KEY` (a deploy key whose public half is in the server's
     `~/.ssh/authorized_keys`), `SSH_KNOWN_HOSTS` (output of `ssh-keyscan -t ed25519 <server IP>`),
     `APP_ENV` (the content of `deploy/app.env.example`, filled in).
   - Optional: "Required reviewers" on the environment, so every deploy waits for your click.
4. Push to `main`, or run the workflow by hand (Actions > Production > Run workflow).

The first deploy makes the internal secrets (`/opt/zahzah/.env.internal`, kept forever), imports the
n8n workflows, and gets the certificate. It needs the DNS record to exist already.

## Day to day

- **Change a setting** (a key, the password): edit the `APP_ENV` secret, then run the workflow again.
- **Change what the bot knows**: edit `brain/<project>.md`, push. No rebuild needed for the bot to read it.
- **n8n editor** (first visit creates its owner account, so do it before anything else):
  `ssh -L 5678:127.0.0.1:4811 <user>@<server>` then open http://localhost:5678.
- **Logs**: `ssh <server> 'cd /opt/zahzah && docker compose -f docker-compose.prod.yml logs -f backend'`.
- **Backup**: `ssh <server> 'docker exec zahzah-database pg_dump -U postgres growth_command' > zahzah-$(date +%F).sql`.

## Meta webhooks (production)

- WhatsApp: `https://zahzah.aurexis.cc/webhook/whatsapp`
- Page comments: `https://zahzah.aurexis.cc/webhook/social-comments`
- Messenger and Instagram messages: `https://zahzah.aurexis.cc/webhook/messenger`

Every other n8n path answers 404 from outside.
