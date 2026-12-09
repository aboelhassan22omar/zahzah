#!/usr/bin/env bash
# Production deploy, run on the server by .github/workflows/deploy.yml (from /opt/zahzah).
#
#   BACKEND_TAG / FRONTEND_TAG   image tags to run (the commit SHA)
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
REGISTRY_PREFIX="${REGISTRY_PREFIX:-ghcr.io/aboelhassan22omar}"
BACKEND_TAG="${BACKEND_TAG:?BACKEND_TAG is required}"
FRONTEND_TAG="${FRONTEND_TAG:?FRONTEND_TAG is required}"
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

# 2. The owner's settings.
[ -f .env.app ] || fail ".env.app is missing: set the APP_ENV secret in GitHub (deploy/README.md)."
owner_password="$(grep -E '^OWNER_PASSWORD=' .env.app | tail -1 | cut -d= -f2- || true)"
[ "${#owner_password}" -ge 12 ] || fail "OWNER_PASSWORD in APP_ENV must be at least 12 characters."
{
  # The owner's file may not override these.
  grep -vE '^(POSTGRES_|SESSION_SECRET|SERVICE_TOKEN|N8N_BASIC_AUTH|N8N_ENCRYPTION_KEY|DATABASE_URL|DEMO_MODE|VITE_DEMO_MODE)=' .env.app || true
  echo
  cat .env.internal
  echo "DEMO_MODE=false"
} > .env
chmod 600 .env .env.internal .env.app

# 3. Images.
touch .env.deploy
cp .env.deploy .env.deploy.prev
{
  echo "BACKEND_IMAGE=$REGISTRY_PREFIX/zahzah-backend"
  echo "BACKEND_TAG=$BACKEND_TAG"
  echo "FRONTEND_IMAGE=$REGISTRY_PREFIX/zahzah-frontend"
  echo "FRONTEND_TAG=$FRONTEND_TAG"
} > .env.deploy
compose() { docker compose --env-file .env --env-file .env.deploy -f docker-compose.prod.yml "$@"; }

compose config -q
log "pulling backend $BACKEND_TAG and frontend $FRONTEND_TAG"
compose pull backend frontend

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
  for _ in $(seq 1 30); do docker exec zahzah-workflows true 2>/dev/null && break; sleep 2; done
  sleep 10
  docker exec zahzah-workflows sh /home/node/workflows/setup/import.sh
  docker restart zahzah-workflows >/dev/null
  echo "$hash" > .workflows.sha
fi

# 5. The public address and its certificate.
bash deploy/scripts/configure-domain.sh

docker image prune -f --filter "until=168h" >/dev/null 2>&1 || true
log "done: backend $BACKEND_TAG, frontend $FRONTEND_TAG"
