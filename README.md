# Tengu

Tengu is an open-source map platform by Shinrinyoku Tech (SYT) for environmental companies. It answers four questions from the records a company already keeps: which weeds are where, what was done about them, whether the land is changing, and what comes next.

It runs inside [GeoLibre](https://github.com/opengeos/GeoLibre), an open-source map workspace, on PostGIS. Its API needs a token for every call.

> **Sample data notice.** All work orders, sites, tasks, chemicals and work logs in this repository are invented. The company named in them, `Cristobal-Eco-Lab`, is not real. No real client, water authority, contractor or observer is named. Everything about chemicals is an example only, not application advice.

![Next work: sites on the map, and the list in the Tengu panel](docs/images/next-work.png)

## What Tengu shows

| Tab | Questions it answers |
|---|---|
| **Next work** | What is due, where and when? Dates from work orders come first. Other dates are forecast from past visits and shown as a range. Each site shows the reasons, a suitable day, and what was asked for against what was done |
| **Species** | Which weeds were found at visits, and is the land changing? The last 12 months are compared with the 12 months before, by weed species and litres of mix |
| **Work** | How much work, where and when? Hours or litres by site and by month, hours by type of work, and chemicals by ingredient |
| **Weather** | Which days suit spraying, cutting or other work? Fourteen days for each council area |

- **The map follows the panel.** Each tab shows its own layer, and the `Client`, `Works`, species and month filters change the map. Click a point to open its site.
- **Every bar is a filter.** Click it again to clear it.
- **Everything else is GeoLibre:** layers, styles, attribute table, processing and export.
- **A label always says which data is shown.** With the sample it reads `Sample data`.

![One site: next work, reasons, and what was asked for and done](docs/images/site.png)

![Work: hours by site, by month and by type of work](docs/images/work.png)

### What it does not claim

- The forecast says what was **usually done**, not what works best. The panel shows how far off it was in tests.
- "Is the land improving?" is an indirect sign. It also changes with budget, contract, weather and record keeping. Weed cover answers it better, and shows as soon as a company sends it.
- The weather limits are examples. A qualified person must set them.

## How the parts fit together

All services bind to `127.0.0.1`. The web gateway on port `8502` serves GeoLibre with the Tengu panel added, and forwards read-only `/api/` requests to PostgREST. It adds the viewer token on the server side, so no token reaches the browser. Other platforms, and the company's own system, call the API on port `8503` with their token.

```mermaid
flowchart LR
  Browser["Browser"] -->|"/ and /api/rpc/*"| Web["web (port 8502)\nGateway, GeoLibre, Tengu panel"]
  Partner["Partner platform\n(e.g. Weedlinks)"] -->|"GET /rpc/* with a partner token"| Api["api (port 8503)\nPostgREST"]
  Company["Company's own system"] -->|"POST /rpc/import_data with the company token"| Api
  Web -->|Adds the viewer token| Api
  Api -->|Checks the token, runs the function| Db["db (port 5436)\nPostgreSQL 17 + PostGIS"]
  Worker["worker\nEvery three hours"] -->|Saves weather and forecast| Db
  Meteo["Open-Meteo.com"] -->|Weather for council centre points| Worker
```

Database schemas:

- `geo`: tables for councils, species, sightings, sites, work orders, work logs, chemicals, weather and forecasts. Not exposed by the API.
- `auth`: `partner_token` table storing token identifiers (`jti`), names, roles, expiry and cancellation times. Not exposed by the API.
- `api`: the functions exposed through PostgREST.

How it is built and why: [docs/design.md](docs/design.md). The full agreement for data and API: [docs/contract.md](docs/contract.md).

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

3. Open `http://127.0.0.1:8502/`. The first forecast appears a minute or so after the first start.

If a container does not start again after a stop on Docker Desktop (`error mounting ... no such file or directory`), run `docker compose up -d --force-recreate`. The data is kept.

To move a database made by version 0.1.0 to this version and keep its tokens, run this once. From version 0.2.0, run only the `008` line and
the last one:

```sh
docker compose exec -T db psql -U postgres -d tengu -v ON_ERROR_STOP=1 < db/004_work_logs.sql
docker compose exec -T db psql -U postgres -d tengu -v ON_ERROR_STOP=1 < db/005_decisions.sql
docker compose exec -T db psql -U postgres -d tengu -v ON_ERROR_STOP=1 < db/006_forecast.sql
docker compose exec -T db psql -U postgres -d tengu -v ON_ERROR_STOP=1 < db/007_panel.sql
docker compose exec -T db psql -U postgres -d tengu -v ON_ERROR_STOP=1 < db/008_simulated_weather.sql
docker compose up -d --build --force-recreate
```

Secrets live in `.env` only and are never committed to git.

`compose.hosted.yml` runs the invented sample for many visitors behind a sign-in gateway. It is how SYT hosts the trial, and it is not needed
on your own computer.

A static edition with invented data can also be built: see [docs/static-demo.md](docs/static-demo.md).

## Using your own company's data

One Tengu serves one environmental company. Set `TENGU_DATA=company` in `.env` before the first start. Tengu then starts with no
sites, and your system sends them through the API with one company token. A database that already holds the sample cannot change:
`docker compose down -v` deletes it, so you can start again.

```sh
docker compose up -d
docker compose run --rm seed python -m tools.issue_token issue --partner "Your company" --role tengu_company --days 90
TOKEN="<the token printed above>"
curl -X POST http://127.0.0.1:8503/rpc/import_data -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d @data.json
```

The fields are in [docs/contract.md](docs/contract.md#sending-company-data). Tengu does not manage work orders: it shows and analyses
what you send. Keep the data file outside this repository.

## Weather and forecast

The `worker` service reads the weather every three hours and forecasts the next work at each site. How it is tested is in
[docs/contract.md](docs/contract.md#forecast). The limits for choosing a day are examples: a qualified person must set them in `geo.day_rule`.

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Only council centre points are sent. The free service is for
non-commercial use, so a company needs its own plan. Set `TENGU_WEATHER=off` to stop it.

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
| `work_orders_geojson` | GeoJSON FeatureCollection of work order points, with dates, status, species, tasks and hours |
| `work_logs_geojson` | GeoJSON FeatureCollection of daily work logs, with activity, people, hours and species |
| `summary` | JSON object with `sample_data`, `totals`, `by_month`, `by_status`, `by_species`, `by_council`, and `work_logs` |
| `chemicals` | Litres of mix and product by ingredient, month and site |
| `site_detail` | One site: what was asked for, what was done, species, chemicals and weed cover |
| `next_work`, `next_work_geojson` | What is next at each site, with its reasons, forecast accuracy and a suitable day. The second is for a map |
| `weather` | Fourteen days for each council, with the good working hours for each type of work |
| `records` | Every record in a short form. The Tengu panel reads this |

The fields of each function are in [docs/contract.md](docs/contract.md#api). The first five accept the same optional query parameters. `chemicals` accepts them too, with dates applied to the day of use, and `p_site`:

- `p_from`, `p_to`: inclusive dates formatted as `YYYY-MM-DD`. Applied to `observed_on`, `scheduled_on` and `worked_on`.
- `p_species`: one `species_code`. An order matches when it targets that species.
- `p_council`: one `lga_code`.

An unknown species or council returns empty lists (councils included) and zero totals. An invalid date returns HTTP `400`. When `p_from` is after `p_to`, nothing matches and the response is empty in the same way as any period without data. In `summary`, `by_month` and `by_species` list only rows with data, while `by_status` always lists all four statuses. With `p_species`, `by_species` lists only that species even when matching orders also target other species.

Example call, with `TENGU_PARTNER_TOKEN` set to the token that `issue` printed:

```sh
curl -H "Authorization: Bearer $TENGU_PARTNER_TOKEN" \
  "http://127.0.0.1:8503/rpc/summary?p_species=blackberry&p_from=2026-07-01&p_to=2026-09-30"
```

### Token responses

| Case | HTTP status |
|---|---|
| Missing, expired or wrongly signed token | `401` |
| Cancelled token or unknown `jti` | `403` |
| Any write except the company's `import_data`, or direct table access | `4xx` |

### Weedlinks connector (optional)

When both `WEEDLINKS_API_URL` and `WEEDLINKS_API_TOKEN` are set, Tengu can read `GET {WEEDLINKS_API_URL}/partner/species` with a bearer token. It matches existing species by `botanical_name`, updates `common_name` and `weed_status`, and sets `source` to `weedlinks`. On any error it changes nothing. Tengu operates fully without this connector.

## Data sources

Public boundary and sighting records come from the Australian Bureau of Statistics (ABS) and the Atlas of Living Australia (ALA). Weather comes from Open-Meteo.com. See [docs/SOURCES.md](docs/SOURCES.md) for source links and licence terms. Exact download dates and record counts are recorded in `data/public/manifest.json`.

## Running the tests

End-to-end and API tests live in `tests/e2e/` and run with Playwright in TypeScript. By default they start a small local mock server at `http://127.0.0.1:8512` using invented data and runtime-generated mock tokens.

```sh
cd tests/e2e
npm install
npx playwright install chromium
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

Run the browser journeys and record one `1920 x 1080` WebM video per journey, with steady pacing pauses:

```sh
npm run test:record
```

Videos and test output are written under `tests/e2e/test-results/` and are ignored by git. The HTML report is written to `tests/e2e/playwright-report/`.

### Running against the real stack

From `tests/e2e`, point the same tests at the running Docker services by setting `BASE_URL` and `API_URL`. The token variables are
optional: tests without their token are skipped, and the tests in `tests/data/` cover every token case on a real database.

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

Page selectors are kept in one file, [tests/e2e/pages/tengu.ts](tests/e2e/pages/tengu.ts).

### Pictures for this page

`npm run docs:images` takes them again from the running stack. It stops if that Tengu does not hold the invented sample.

### Data tests

Database, import and forecast tests are in `tests/data/`. See [tests/data/README.md](tests/data/README.md).

### Browser system packages

Playwright uses Chromium. If Chromium reports missing shared system libraries on Linux, install them with your distribution package manager (for example via `npx playwright install-deps chromium` run by an administrator).

## Security

Report a problem in private: see [SECURITY.md](SECURITY.md). What is protected and how is in [docs/threat-model.md](docs/threat-model.md).

## Licence

- **Code:** MIT License. See [LICENSE](LICENSE). Copyright (c) 2026 Shinrinyoku Tech (SYT).
- **Name and logo:** The Tengu name and logo belong to Shinrinyoku Tech (SYT) and are not covered by the MIT licence.
- **Public data:** Public datasets keep their own licences and attribution requirements. See [docs/SOURCES.md](docs/SOURCES.md).
- **Work orders, sites, tasks, chemicals and work logs:** Invented sample data with no real operational records.
