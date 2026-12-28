# Tengu

Tengu is an open-source map platform on PostGIS by Shinrinyoku Tech (SYT). It brings together public weed sighting records, local council boundaries (LGA polygons), and field work orders behind a read-only API secured with bearer tokens.

> **Sample data notice.** All work orders, sites, tasks and work logs in this repository are invented sample records. The operator named in those records, `Cristobal-Eco-Lab`, is not a real company. No real client, water authority, contractor or observer is named. `active_ingredient` stays in the database and is not returned by the API; anything that displays it later must carry the words "Example only, not application advice".

## What Tengu shows

The web interface displays four map layers, four dashboard tiles, three charts, and filters:

- **Layers:** `Council areas`, `Weed sightings`, `Work orders`, `Work logs`.
- **Dashboard tiles:** `Orders`, `Open orders`, `Sites`, `Sightings`.
- **Charts:** `Orders by month`, `Orders by status`, `Hours by activity`.
- **Selectors:** `Period`, `Species`, `Council`, and `Work log activity` for the map.
- **Always-visible label:** `Sample data`.

Sightings are a sample of at most 600 records per species, so counts do not compare how common two species are. Both the web page and this README state that limit.

For each council area, Tengu calculates an illustrative **gap**: the council's share of all weed sightings minus its share of all work orders, expressed in percentage points to one decimal place. Shares cover every council for the selected period and species. Gap is `null` when either total is zero. Gap is always described as illustrative because sighting volume reflects reporting effort as well as weed presence.

![The Tengu map with every species: council areas shaded by work orders, weed sightings, work order sites and work logs](docs/images/map.png)

![The same map filtered to blackberry, with totals and charts for that species](docs/images/blackberry.png)

## How the parts fit together

All services bind to `127.0.0.1`. External platforms call the API on port `8503` with a partner token. The web gateway on port `8502` serves the Tengu page at `/`, with GeoLibre as its map, and forwards `/api/` requests to PostgREST, adding the viewer token on the server side so no token reaches the browser.

```mermaid
flowchart LR
  Browser["Browser (map viewer)"] -->|GET / and /api/rpc/*| Web["web (port 8502)\nGateway and GeoLibre"]
  Partner["Partner platform\n(e.g. Weedlinks)"] -->|GET /rpc/* with Bearer token| Api["api (port 8503)\nPostgREST"]
  Web -->|Adds viewer token server-side| Api
  Api -->|Checks jti and runs read-only functions| Db["db (port 5436)\nPostgreSQL 17 + PostGIS"]
```

Database schemas:

- `geo`: base tables for councils, species, sightings, sites, work orders, tasks, and work logs. Not exposed by the API.
- `auth`: `partner_token` table storing token identifiers (`jti`), partner names, roles, expiry, and cancellation timestamps. Not exposed by the API.
- `api`: five read-only functions exposed through PostgREST.

## Quick start

Prerequisite: Docker with Compose.

1. Create `.env` with random local passwords:

   ```sh
   sh tools/init_env.sh
   ```

   To read species names from Weedlinks, also set `WEEDLINKS_API_URL` and `WEEDLINKS_API_TOKEN` in that file.
2. Start the services:

   ```sh
   docker compose up
   ```

3. Open the map page at `http://127.0.0.1:8502/`.
4. Confirm the API responds with a valid token at `http://127.0.0.1:8503/rpc/summary`.

If a container does not start again after a stop on Docker Desktop (`error mounting ... no such file or directory`), run `docker compose up -d --force-recreate`. The data is kept.

To move a database made by version 0.1.0 to this version and keep its tokens, run this once:

```sh
docker compose exec -T db psql -U postgres -d tengu -v ON_ERROR_STOP=1 < db/004_work_logs.sql
docker compose up -d --build --force-recreate
```

Secrets live in `.env` only and are never committed to git.

## Connecting another platform

Tengu is independent. Another platform connects over HTTP using a signed HS256 JWT bearer token. There is no anonymous role.

### Issue, list and cancel tokens

Use `tools/issue_token.py`, which runs in the `seed` image:

```sh
docker compose run --rm seed python -m tools.issue_token issue --partner weedlinks --role tengu_partner --days 90
docker compose run --rm seed python -m tools.issue_token list
docker compose run --rm seed python -m tools.issue_token cancel <jti>
```

`issue` prints the token once. The token itself is not stored; only its identifier (`jti`), partner name, role, issue time, expiry time, and cancellation time are stored in `auth.partner_token`.

### Call the API

Send the token in the `Authorization` header to `http://127.0.0.1:8503/rpc/<function>`.

| Function | Returns |
|---|---|
| `councils_geojson` | GeoJSON FeatureCollection of council polygons (`lga_code`, `lga_name`, `sightings`, `orders`, `open_orders`, `sites`, `gap`) |
| `sightings_geojson` | GeoJSON FeatureCollection of sighting points (`sighting_id`, `species_code`, `common_name`, `observed_on`, `lga_code`, `lga_name`, `provider`, `licence`, `source_url`) |
| `work_orders_geojson` | GeoJSON FeatureCollection of work order points at each site (`order_id`, `site_name`, `asset_type`, `lga_code`, `lga_name`, `scheduled_on`, `month`, `order_type`, `status`, `species`, `tasks`, `description`, `operator`) |
| `work_logs_geojson` | GeoJSON FeatureCollection of daily work logs near each site (`log_id`, `order_id`, `worked_on`, `month`, `activity`, `activity_name`, `people`, `hours`, `note`, `site_name`, `asset_type`, `lga_code`, `lga_name`, `species`, `operator`) |
| `summary` | JSON object with `sample_data`, `totals`, `by_month`, `by_status`, `by_species`, `by_council`, and `work_logs` |

All five functions accept the same optional query parameters:

- `p_from`, `p_to`: inclusive dates formatted as `YYYY-MM-DD`. Applied to `observed_on`, `scheduled_on` and `worked_on`.
- `p_species`: one `species_code`. An order matches when it targets that species.
- `p_council`: one `lga_code`.

An unknown species or council returns empty lists (councils included) and zero totals. An invalid date returns HTTP `400`. When `p_from` is after `p_to`, nothing matches and the response is empty in the same way as any period without data. In `summary`, `by_month` and `by_species` list only rows with data, while `by_status` always lists all four statuses. With `p_species`, `by_species` lists only that species even when matching orders also target other species.

Example call:

```sh
curl -H "Authorization: Bearer $TENGU_PARTNER_TOKEN" \
  "http://127.0.0.1:8503/rpc/summary?p_species=blackberry&p_from=2026-07-01&p_to=2026-09-30"
```

### Token responses

| Case | HTTP status |
|---|---|
| Missing, expired or wrongly signed token | `401` |
| Cancelled token or unknown `jti` | `403` |
| Any write request or direct table access | `4xx` |

### Weedlinks connector (optional)

When both `WEEDLINKS_API_URL` and `WEEDLINKS_API_TOKEN` are set, Tengu can read `GET {WEEDLINKS_API_URL}/partner/species` with a bearer token. It matches existing species by `botanical_name`, updates `common_name` and `weed_status`, and sets `source` to `weedlinks`. On any error it changes nothing. Tengu operates fully without this connector.

## Data sources

Public boundary and sighting records come from the Australian Bureau of Statistics (ABS) and the Atlas of Living Australia (ALA). See [docs/SOURCES.md](docs/SOURCES.md) for source links and licence terms. Exact download dates and record counts are recorded in `data/public/manifest.json`.

## Running the tests

End-to-end and API tests live in `tests/e2e/` and run with Playwright in TypeScript. By default they start a small local mock server at `http://127.0.0.1:8512` using invented data and runtime-generated mock tokens.

```sh
cd tests/e2e
npm install
npm test
```

Run only the API and token checks (no video):

```sh
npm run test:api
```

Run the API checks against the large mock dataset (5,000 sightings across 10 species, 1,200 orders):

```sh
npm run test:api:large
```

Run the five user journeys and record one `1920 x 1080` WebM video per journey, with steady pacing pauses:

```sh
npm run test:record
```

Videos and test output are written under `tests/e2e/test-results/` and are ignored by git. The HTML report is written to `tests/e2e/playwright-report/`.

### Running against the real stack

Point the same test suite at the running Docker services by setting `BASE_URL`, `API_URL`, and the token variables:

```sh
BASE_URL=http://127.0.0.1:8502 \
API_URL=http://127.0.0.1:8503 \
TENGU_PARTNER_TOKEN="<valid-partner-token>" \
TENGU_EXPIRED_TOKEN="<expired-partner-token>" \
TENGU_CANCELLED_TOKEN="<cancelled-partner-token>" \
TENGU_UNKNOWN_TOKEN="<unknown-jti-token>" \
TENGU_WRONG_SIGNATURE_TOKEN="<wrongly-signed-token>" \
TENGU_WRONG_ROLE_TOKEN="<mismatched-role-token>" \
npm test
```

Page selectors are kept in one file, [tests/e2e/pages/tengu.ts](tests/e2e/pages/tengu.ts), so adapting the suite to the GeoLibre interface requires editing only that file.

### Browser system packages

Playwright uses Chromium. If Chromium is not yet installed on a new machine, install it with `npx playwright install chromium`. If Chromium reports missing shared system libraries on Linux, install them with your distribution package manager (for example via `npx playwright install-deps chromium` run by an administrator).

## Licence

- **Code:** MIT License. See [LICENSE](LICENSE). Copyright (c) 2026 Shinrinyoku Tech (SYT).
- **Name and logo:** The Tengu name and logo belong to Shinrinyoku Tech (SYT) and are not covered by the MIT licence.
- **Public data:** Public datasets keep their own licences and attribution requirements. See [docs/SOURCES.md](docs/SOURCES.md).
- **Work orders, sites, tasks and work logs:** Invented sample data with no real operational records.
