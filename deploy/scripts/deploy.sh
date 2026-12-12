#!/usr/bin/env bash
# Production deploy, run on the server by .github/workflows/deploy.yml (from /opt/zahzah).
#
#   BACKEND_TAG / FRONTEND_TAG   image tags to run (the commit SHA); empty = keep the running one
#
# Settings:
#   .env.internal  made once here and kept forever: database, session, service and n8n secrets.
#                  (The database password must never change once the volume exists.)
#   .env.app       the owner's settings, written by the pipeline from the APP_ENV GitHub secret.
#   .env           = both, rebuilt on every deploy. Never edit it by hand.
#
# If the new backend does not become healthy, the previous images come back.
set -Eeuo pipefail

APP_DIR="${APP_DIR:-/opt/zahzah}"
REGISTRY_PREFIX="${REGISTRY_PREFIX:-ghcr.io/aboelhassan22omar/zahzah}"
BACKEND_TAG="${BACKEND_TAG:-}"
FRONTEND_TAG="${FRONTEND_TAG:-}"
cd "$APP_DIR"
umask 077

log() { printf '[deploy] %s\n' "$*"; }
fail() { printf '::error::%s\n' "$*" >&2; exit 1; }
random() { head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c "${1:-48}"; }

# 1. Internal secrets: once.
if [ ! -f .env.internal ]; then
  log "first deploy: creating internal secrets"
  {
    echo "POSTGRES_USER=postgres"
    echo "POSTGRES_DB=growth_command"
    echo "POSTGRES_PASSWORD=$(random 40)"
    echo "SESSION_SECRET=$(random 64)"
    echo "SERVICE_TOKEN=$(random 64)"
    echo "N8N_BASIC_AUTH_USER=admin"
    echo "N8N_BASIC_AUTH_PASSWORD=$(random 32)"
    echo "N8N_ENCRYPTION_KEY=$(random 48)"
  } > .env.internal
fi

# The online store signs its new orders with this (POST /api/integrations/store/orders). Made once
# unless the owner set it in .env.app; the store's admin needs the same value.
if ! grep -qE '^STORE_WEBHOOK_SECRET=.+' .env.internal && ! grep -qE '^STORE_WEBHOOK_SECRET=.+' .env.app 2>/dev/null; then
  echo "STORE_WEBHOOK_SECRET=$(random 48)" >> .env.internal
  log "created STORE_WEBHOOK_SECRET for the online store; read it with: grep STORE_WEBHOOK_SECRET $APP_DIR/.env.internal"
fi

# 2. The owner's settings.
[ -s .env.app ] || fail ".env.app is missing: set the PROD_ENV_FILE secret for the first deploy (deploy/README.md)."
grep -qE '^OWNER_PASSWORD=.+' .env.app || fail "OWNER_PASSWORD is missing in .env.app."
{
  # The owner's file may not override these. It may be a copy of a laptop .env, so its local
  # addresses, ports and paths are dropped too and the production values are written instead.
  grep -vE '^(POSTGRES_|SESSION_SECRET|SERVICE_TOKEN|N8N_|DATABASE_URL|DEMO_MODE|VITE_DEMO_MODE|AI_DEMO_MODE|PUBLIC_MEDIA_BASE_URL|TIKTOK_REDIRECT_URI|SERVICES_|MEDIA_OUTPUT_DIR|FFMPEG_PATH|DASHBOARD_PORT|S3_PUBLIC_BASE_URL)=' .env.app || true
  echo
  cat .env.internal
  echo "DEMO_MODE=false"
  echo "AI_DEMO_MODE=false"
  echo "PUBLIC_MEDIA_BASE_URL=https://zahzah.aurexis.cc"
  echo "N8N_WEBHOOK_BASE_URL=https://zahzah.aurexis.cc"
  echo "TIKTOK_REDIRECT_URI=https://zahzah.aurexis.cc/api/integrations/tiktok/callback"
} > .env
chmod 600 .env .env.internal .env.app

# 3. Images: only the changed ones move; the others keep the version already running.
touch .env.deploy
cp .env.deploy .env.deploy.prev
current() { grep -E "^$1=" .env.deploy.prev | tail -1 | cut -d= -f2- || true; }
BACKEND_TAG="${BACKEND_TAG:-$(current BACKEND_TAG)}"
FRONTEND_TAG="${FRONTEND_TAG:-$(current FRONTEND_TAG)}"
[ -n "$BACKEND_TAG" ] && [ -n "$FRONTEND_TAG" ] || fail "the first deploy needs both images (run the pipeline with deploy_all)."
{
  echo "BACKEND_IMAGE=$REGISTRY_PREFIX/backend"
  echo "BACKEND_TAG=$BACKEND_TAG"
  echo "FRONTEND_IMAGE=$REGISTRY_PREFIX/frontend"
  echo "FRONTEND_TAG=$FRONTEND_TAG"
} > .env.deploy
compose() { docker compose --env-file .env --env-file .env.deploy -f docker-compose.prod.yml "$@"; }

compose config -q
log "backend $BACKEND_TAG, frontend $FRONTEND_TAG"
for service in backend frontend; do
  image="$(compose config --images | grep "/$service:" | head -1)"
  docker image inspect "$image" >/dev/null 2>&1 || compose pull "$service"
done

wait_healthy() {
  local status=""
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null || echo missing)"
    [ "$status" = "healthy" ] && { log "$1 is healthy"; return 0; }
    sleep 5
  done
  docker logs --tail 80 "$1" || true
  return 1
}

compose up -d --remove-orphans
if ! wait_healthy zahzah-backend; then
  log "the new backend is not healthy: going back to the previous images"
  if [ -s .env.deploy.prev ]; then
    cp .env.deploy.prev .env.deploy
    compose up -d --remove-orphans
    wait_healthy zahzah-backend || true
  fi
  fail "deploy failed; the previous version is running"
fi

# 4. n8n workflows: imported again only when their files changed.
hash="$(cat workflows/*.json workflows/setup/import.sh | sha256sum | cut -d' ' -f1)"
if [ "$(cat .workflows.sha 2>/dev/null || true)" != "$hash" ]; then
  log "importing the n8n workflows"
  # Alone, in a one-off container: next to the running n8n, two n8n processes do not fit in its
  # memory limit (the import was killed on the first deploy), and both would migrate its database.
  compose stop workflows
  if ! compose run --rm --no-deps --entrypoint sh workflows /home/node/workflows/setup/import.sh; then
    compose up -d workflows
    fail "the n8n workflows could not be imported; n8n runs with the previous ones"
  fi
  compose up -d workflows
  echo "$hash" > .workflows.sha
fi

# n8n answers the Meta webhooks: a deploy is only done once it does.
n8n_ready=false
for _ in $(seq 1 36); do
  curl -fsS -o /dev/null --max-time 5 "http://127.0.0.1:${N8N_PORT:-4811}/healthz" && { n8n_ready=true; break; }
  sleep 5
done
if [ "$n8n_ready" != true ]; then
  docker ps -a --filter name=zahzah-workflows --format '{{.Names}} {{.Status}}' || true
  docker logs --tail 120 zahzah-workflows 2>&1 || true
  fail "n8n does not answer on 127.0.0.1:${N8N_PORT:-4811}: WhatsApp and comments would not reach the bot"
fi
log "n8n is up"

# 5. The public address and its certificate.
bash deploy/scripts/configure-domain.sh

docker image prune -f --filter "until=168h" >/dev/null 2>&1 || true
log "done: backend $BACKEND_TAG, frontend $FRONTEND_TAG"
