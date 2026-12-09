#!/usr/bin/env bash
# Publishes zahzah.aurexis.cc on the host nginx and gets its certificate. Safe to re-run:
# it only changes what is missing. Other sites on this host are never touched.
#
# nginx refuses a server block whose certificate file does not exist yet, so the first run
# publishes HTTP only (enough for the certificate challenge), then the full HTTPS site.
set -Eeuo pipefail

DOMAIN="${DOMAIN:-zahzah.aurexis.cc}"
APP_DIR="${APP_DIR:-/opt/zahzah}"
SRC="$APP_DIR/deploy/nginx/$DOMAIN.conf"
WEBROOT=/var/www/certbot
CERT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
if [ "$(id -u)" -eq 0 ]; then SUDO=""; else SUDO="sudo"; fi

log() { printf '[domain] %s\n' "$*"; }
fail() { printf '[domain] ERROR: %s\n' "$*" >&2; exit 1; }

command -v nginx >/dev/null 2>&1 || fail "nginx is not installed on this host (apt install nginx), or another proxy owns ports 80/443. See deploy/README.md."
if ! command -v certbot >/dev/null 2>&1; then
  log "installing certbot"
  $SUDO apt-get update -qq && $SUDO DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot
fi

if [ -d /etc/nginx/sites-available ]; then
  TARGET="/etc/nginx/sites-available/$DOMAIN.conf"
  LINK="/etc/nginx/sites-enabled/$DOMAIN.conf"
else
  TARGET="/etc/nginx/conf.d/$DOMAIN.conf"
  LINK=""
fi

install_conf() {
  local content="$1"
  if [ -f "$TARGET" ] && [ "$(cat "$TARGET")" = "$content" ]; then return 1; fi
  [ -f "$TARGET" ] && $SUDO cp "$TARGET" "$TARGET.bak"
  printf '%s\n' "$content" | $SUDO tee "$TARGET" >/dev/null
  [ -n "$LINK" ] && $SUDO ln -sf "$TARGET" "$LINK"
  if ! $SUDO nginx -t 2>/dev/null; then
    [ -f "$TARGET.bak" ] && $SUDO mv "$TARGET.bak" "$TARGET" || $SUDO rm -f "$TARGET" ${LINK:+"$LINK"}
    $SUDO nginx -t || true
    fail "nginx rejected the new $DOMAIN config; the previous one was restored"
  fi
  $SUDO systemctl reload nginx 2>/dev/null || $SUDO nginx -s reload
  return 0
}

$SUDO mkdir -p "$WEBROOT"
if ! $SUDO test -f "$CERT"; then
  log "no certificate yet: publishing HTTP for the challenge"
  install_conf "$(awk 'BEGIN{n=0} /^server \{/{n++} n==1' "$SRC")" || true
  # The DNS record must point here first.
  ip="$(curl -s --max-time 10 https://api.ipify.org || true)"
  dns="$(getent hosts "$DOMAIN" | awk '{print $1}' | head -1 || true)"
  [ -n "$dns" ] || fail "$DOMAIN has no DNS record yet. Add an A record: zahzah -> ${ip:-the IP of this server}, then deploy again."
  log "requesting the certificate"
  email="$(cat "$APP_DIR/.letsencrypt-email" 2>/dev/null || true)"
  if [ -n "$email" ]; then account=(-m "$email"); else account=(--register-unsafely-without-email); fi
  $SUDO certbot certonly --webroot -w "$WEBROOT" -d "$DOMAIN" --non-interactive --agree-tos "${account[@]}" --keep-until-expiring
fi

if install_conf "$(cat "$SRC")"; then log "published https://$DOMAIN"; else log "https://$DOMAIN already up to date"; fi
