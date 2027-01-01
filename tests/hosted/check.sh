#!/usr/bin/env bash
# Start the hosted stack from local images and check its limits. Needs Docker, curl and Node with Playwright in tests/e2e.
set -euo pipefail
cd "$(dirname "$0")/../.."
POSTGRES_PASSWORD=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
AUTHENTICATOR_PASSWORD=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
PGRST_JWT_SECRET=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
export POSTGRES_PASSWORD AUTHENTICATOR_PASSWORD PGRST_JWT_SECRET
dc() { docker compose -p tengu-hosted-test -f compose.hosted.yml -f tests/hosted/compose.test.yml "$@"; }
page=http://127.0.0.1:18702
say() { printf '%s\n' "$*"; }
fail() { say "FAIL: $*"; dc ps -a; dc logs --tail 20; exit 1; }
trap 'dc down -v >/dev/null 2>&1' EXIT

dc up -d --no-build --quiet-pull >/dev/null 2>&1 || fail "the stack did not start"
for _ in $(seq 60); do
  curl -fsS "$page/api/rpc/next_work" 2>/dev/null | grep -q '"site_id"' && break
  sleep 2
done
curl -fsS "$page/api/rpc/next_work" | grep -q '"site_id"' || fail "no forecast"

for service in db worker api web; do
  id=$(dc ps -q "$service")
  state=$(docker inspect "$id" --format '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}} {{gt .HostConfig.Memory 0}} {{.Config.User}}')
  [[ $state == "true [ALL] [no-new-privileges:true] true "?* && $state != *" root" && $state != *" 0" ]] || fail "$service is not locked down: $state"
done
say "ok: read-only, no capabilities, memory limits, no root"

if dc exec -T worker python -c "import socket; socket.create_connection(('1.1.1.1', 443), 5)" 2>/dev/null; then fail "the data network reaches the internet"; fi
say "ok: the data network has no way out"

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
[ "$(code -X POST "$page/api/rpc/import_data")" = 404 ] || fail "import is reachable"
[ "$(code -X POST "$page/api/rpc/records")" = 403 ] || fail "POST is allowed"
[ "$(code "$page/api/")" = 404 ] || fail "the API root is reachable"
curl -fsS "$page/api/rpc/weather" | grep -q 'Simulated weather' || fail "the weather is not marked as simulated"
[ "$(curl -fsS "$page/api/rpc/records" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["sites"]))')" = 150 ] || fail "not the reviewed sample"
say "ok: read-only API, reviewed sample, simulated weather"

for path in / /api/rpc/weather /assets/none.js; do
  headers=$(curl -s -D - -o /dev/null "$page$path")
  for name in Content-Security-Policy X-Content-Type-Options Strict-Transport-Security X-Frame-Options; do
    grep -qi "^$name:" <<<"$headers" || fail "$path has no $name"
  done
done
say "ok: security headers"

slow=$(seq 120 | xargs -P 30 -I{} curl -s -o /dev/null -w '%{http_code}\n' -H 'X-Forwarded-User: one' "$page/api/rpc/weather" | grep -c 429 || true)
[ "$slow" -gt 0 ] || fail "one person is not limited"
[ "$(code -H 'X-Forwarded-User: two' "$page/api/rpc/weather")" = 200 ] || fail "one busy person blocks another"
say "ok: one busy person is limited and others are not"

if dc logs 2>&1 | grep -qE 'eyJ[A-Za-z0-9_-]{8,}|Bearer '; then fail "a token is in the logs"; fi
say "ok: no token in the logs"

(cd tests/e2e && DEMO_URL="$page" node hosted-smoke.mjs)
