#!/usr/bin/env bash
# Run from a clean checkout. Never connect to an existing stack or database.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ! -e dist && ! -e .env ]] || { echo "Use a clean checkout without dist or .env" >&2; exit 1; }
export TENGU_MODE=static TENGU_DATA=sample TENGU_WEATHER=off
export TENGU_COUNCILS=./data/public/councils.geojson TENGU_WEB_PORT=18502 TENGU_API_PORT=18503 TENGU_DB_PORT=15436
# The static site has no imports and no processing.
export TENGU_CAPABILITIES=project:edit,export:data TENGU_EMBED_ORIGINS=https://demo.shinrinyoku.tech
export WEEDLINKS_API_URL='' WEEDLINKS_API_TOKEN='' OPEN_METEO_API_KEY='' TENGU_LABEL=''
POSTGRES_PASSWORD=$(openssl rand -hex 32)
AUTHENTICATOR_PASSWORD=$(openssl rand -hex 32)
PGRST_JWT_SECRET=$(openssl rand -hex 32)
export POSTGRES_PASSWORD AUTHENTICATOR_PASSWORD PGRST_JWT_SECRET
stack="tengu-demo-$(openssl rand -hex 8)"
dc() { docker compose -f compose.yml -p "$stack" "$@"; }
trap 'dc down -v' EXIT
dc build seed worker
dc up -d web
dc exec -T db psql -X -U postgres -d tengu -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM geo.instance WHERE sample_data AND label = 'Sample data') THEN
    RAISE EXCEPTION 'Demo export requires a fresh sample';
  END IF;
END $$;
SQL
dc run --rm --no-deps worker python -m pipeline.simulated_weather
dc run --rm --no-deps worker python -m pipeline.forecast
curl -fsS --retry 12 --retry-all-errors --retry-delay 2 http://127.0.0.1:18502/api/rpc/records -o /dev/null
mkdir dist
dc cp geolibre:/usr/share/nginx/html/. dist/
# SQL and notebooks are off in the demo. Their files are also over the 25 MiB limit of Cloudflare Pages.
rm -rf dist/jupyterlite dist/assets/duckdb-*.wasm dist/plugins/.gitignore
cp demo/geolibre-licence.txt dist/
node demo/export.mjs
