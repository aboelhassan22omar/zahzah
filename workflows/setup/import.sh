#!/bin/sh
# Imports the Zahzah (ORBIT) workflows into n8n. Safe to run as often as you like.
# Run it inside the container:
#   docker exec growth-command-workflows sh /home/node/workflows/setup/import.sh
# and restart the container afterwards.
set -eu

DIR=$(cd "$(dirname "$0")/.." && pwd)
IDS="orbitContent0001 orbitMetrics0002 orbitWhatsapp003 orbitDigest00004 orbitBuyer000005 orbitMessenger06"
FILES="01-daily-content-autopost.json 02-social-and-ads-metrics-sync.json 03-whatsapp-24-7-autoresponder.json 04-comment-to-dm-and-weekly-digest.json 05-media-buyer.json 06-messenger-instagram-dm.json"

if [ -z "${ORBIT_PG_USER:-}" ] || [ -z "${ORBIT_PG_PASSWORD:-}" ] || [ -z "${ORBIT_PG_DB:-}" ]; then
  echo "ORBIT_PG_USER, ORBIT_PG_PASSWORD or ORBIT_PG_DB is missing. Recreate the container with: docker compose up -d workflows" >&2
  exit 1
fi
[ -n "${SERVICE_TOKEN:-}" ] || { echo "SERVICE_TOKEN is missing in .env" >&2; exit 1; }

# The password only ever exists in a private temp file that is deleted right after the import.
umask 077
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT INT TERM

node -e '
  require("fs").writeFileSync(process.argv[1], JSON.stringify([{
    id: "orbitGrowthPg001", name: "Growth Command Postgres", type: "postgres",
    data: { host: "database", port: 5432, database: process.env.ORBIT_PG_DB, user: process.env.ORBIT_PG_USER,
            password: process.env.ORBIT_PG_PASSWORD, ssl: "disable", sshTunnel: false, maxConnections: 10 },
  }]));' "$TMP/credential.json"

# n8n prints errors but still exits with 0, so the output is checked instead.
run() {
  if ! n8n "$@" > "$TMP/out" 2>&1 || grep -qiE "an error occurred|^error|not supported|not found|failed" "$TMP/out"; then
    echo "n8n $1 failed:" >&2
    cat "$TMP/out" >&2
    exit 1
  fi
}

echo "1/3 Saving the Postgres credential"
run import:credentials --input="$TMP/credential.json"

echo "2/3 Importing 6 workflows"
for file in $FILES; do run import:workflow --input="$DIR/$file"; done

echo "3/3 Publishing"
for id in $IDS; do run publish:workflow --id="$id"; done

n8n list:workflow --active=true --onlyId > "$TMP/active" 2>/dev/null
for id in $IDS; do
  grep -q "$id" "$TMP/active" || { echo "Workflow $id is not active after the import" >&2; exit 1; }
done

echo "Done. All 6 workflows are published."
echo "Now (re)start n8n so it picks them up."
