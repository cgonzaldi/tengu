# Tengu contract, version 1

Tengu is an open-source map platform on PostGIS by Shinrinyoku Tech (SYT). This file is the shared agreement
between everyone building it. Change it only through the integrator. If something is wrong or missing, report it.

Tengu is independent. Other platforms connect to it through its API with a token. Weedlinks is the first partner.

## Services

All ports are bound to `127.0.0.1`.

| Service | Port | What it is |
|---|---|---|
| `web` | 8502 | Gateway: the Tengu page at `/` with GeoLibre as its map, and the Tengu API at `/api/`. It adds the viewer token on the server side |
| `geolibre` | none | The map engine. Reached only through `web` |
| `seed` | none | Loads the data and prepares the viewer token, then exits |
| `api` | 8503 | PostgREST. Every call needs a token |
| `db` | 5436 | PostGIS on Postgres 17, database `tengu` |

## Folders and owners

| Path | Owner |
|---|---|
| `db/`, `pipeline/`, `integrations/`, `data/public/`, `tools/issue_token.py`, `tests/data/`, `pyproject.toml` | Data |
| `tests/e2e/`, `README.md`, `docs/SOURCES.md` | Tests and documentation |
| `compose.yml`, `.env.example`, `web/`, `project/`, `config/`, `tools/init_env.sh`, `docs/contract.md`, `docs/design.md`, `tools/leak_check.py`, `LICENSE`, `.gitignore` | Integrator |

## Environment variables

`POSTGRES_PASSWORD`, `AUTHENTICATOR_PASSWORD`, `PGRST_JWT_SECRET` (at least 32 characters), and the optional
`WEEDLINKS_API_URL` and `WEEDLINKS_API_TOKEN`. Values live in `.env`, never in git. `tools/init_env.sh` creates it.
The viewer token is issued by `seed` and kept in a Docker volume that only `seed` and `web` can read.
Tools run outside Docker also need `DATABASE_URL`.

## Database

Schemas: `geo` (tables, not exposed), `api` (functions, exposed), `auth` (tokens, not exposed). Geometry is EPSG:4326.
SQL files in `db/` are numbered and run in order when the database is first created.

| Table | Columns |
|---|---|
| `geo.lga` | `lga_code` text key, `lga_name`, `geom` MultiPolygon |
| `geo.species` | `species_code` text key, `common_name`, `botanical_name` unique, `weed_status` null, `source` |
| `geo.sighting` | `sighting_id` text key, `species_code`, `lga_code`, `observed_on` date, `provider`, `licence`, `source_url`, `geom` Point |
| `geo.site` | `site_id` text key, `site_name`, `asset_type`, `lga_code`, `geom` Point, `client` |
| `geo.work_order` | `order_id` text key, `site_id`, `operator`, `order_type`, `scheduled_on` date, `status`, `description` |
| `geo.work_order_species` | `order_id`, `species_code`, both as key |
| `geo.work_order_task` | `order_id`, `task_no`, `task_type`, `active_ingredient` null. Key is `order_id`, `task_no` |
| `geo.work_log` | `log_id` text key, `order_id`, `worked_on` date, `activity`, `people`, `hours`, `note`, `geom` Point |
| `auth.partner_token` | `jti` uuid key, `partner`, `role`, `issued_at`, `expires_at`, `cancelled_at` null |

Allowed values:

- `asset_type`: `waterway`, `wetland`, `drain`, `retarding_basin`, `treatment_plant`, `pump_station`
- `status`: `planned`, `in_progress`, `completed`, `cancelled`. **Open** means `planned` or `in_progress`
- `task_type`: `spray`, `cut_and_paint`, `hand_removal`, `slashing`, `planting`, `litter_removal`, `watering`
- `activity`: `chemical_spray`, `brushcutting`, `hand_weeding`, `cut_and_paint`, `planting`, `litter_removal`, `watering`
- `order_type`: `planned_maintenance`, `reactive`
- `client`: `Cristobal-Eco-Lab` in the sample. The column takes any name
- `operator`: always `Cristobal-Eco-Lab`, an invented company
- `licence`: `CC-BY` or `CC0`

| `species_code` | Common name | Botanical name |
|---|---|---|
| `blackberry` | Blackberry | *Rubus fruticosus* agg. |
| `african-boxthorn` | African boxthorn | *Lycium ferocissimum* |
| `artichoke-thistle` | Artichoke thistle | *Cynara cardunculus* |
| `spear-thistle` | Spear thistle | *Cirsium vulgare* |
| `serrated-tussock` | Serrated tussock | *Nassella trichotoma* |
| `chilean-needle-grass` | Chilean needle grass | *Nassella neesiana* |
| `willow` | Willow | *Salix* spp. |
| `desert-ash` | Desert ash | *Fraxinus angustifolia* |
| `kikuyu` | Kikuyu | *Cenchrus clandestinus* |
| `prickly-pear` | Prickly pear | *Opuntia* spp. |

## API

`GET /rpc/<function>`, or `/api/rpc/<function>` through the web gateway. All functions are read-only and return JSON.

Every function takes the same optional filters:

| Parameter | Meaning |
|---|---|
| `p_from`, `p_to` | Dates as `YYYY-MM-DD`, both inclusive. They apply to `observed_on`, `scheduled_on` and `worked_on` |
| `p_species` | One `species_code`. An order matches when it targets that species, and so do its logs |
| `p_council` | One `lga_code` |

An unknown species or council gives empty lists (councils included) and zero totals, not an error. An invalid date gives
400. When `p_from` is after `p_to`, nothing matches, and the result is empty in the same way as any period without data.
Coordinates have at most 5 decimal places. Lists have a stable order, so equal calls give equal output.

**`councils_geojson`**: FeatureCollection of polygons. Properties: `lga_code`, `lga_name`, `sightings`, `orders`,
`open_orders`, `sites`, `gap`.

- `sites` counts distinct sites that have a matching order.
- `gap` is the council's share of all sightings minus its share of all orders, in percentage points, to one decimal.
  Shares use the period and species filters and always cover every council. `gap` is null when either total is zero.
- Every council is returned, with zeros where nothing matches. With `p_council`, only that council is returned.

**`sightings_geojson`**: FeatureCollection of points. Properties: `sighting_id`, `species_code`, `common_name`,
`observed_on`, `lga_code`, `lga_name`, `provider`, `licence`, `source_url`.

**`work_orders_geojson`**: FeatureCollection of points at the site. Properties: `order_id`, `site_name`, `asset_type`,
`lga_code`, `lga_name`, `scheduled_on`, `month` (`YYYY-MM`), `order_type`, `status`, `species` and `tasks` (text joined
with `, `, common names and task types), `description`, `operator`.

**`work_logs_geojson`**: FeatureCollection of points at the work area, near the site. One log is one activity on one day.
Properties: `log_id`, `order_id`, `worked_on`, `month` (`YYYY-MM`), `activity`, `activity_name` (for display), `people`,
`hours` (all people together), `note`, `site_id`, `client`, `site_name`, `asset_type`, `lga_code`, `lga_name`, `species`, `operator`.

**`summary`**:

```json
{
  "sample_data": true,
  "totals": {"orders": 0, "open_orders": 0, "sites": 0, "sightings": 0},
  "by_month": [{"month": "2026-01", "orders": 0, "sightings": 0}],
  "by_status": [{"status": "planned", "orders": 0}],
  "by_species": [{"species_code": "willow", "common_name": "Willow", "botanical_name": "Salix spp.", "orders": 0, "sightings": 0}],
  "by_council": [{"lga_code": "00000", "lga_name": "Example", "orders": 0, "open_orders": 0, "sites": 0, "sightings": 0, "gap": null}],
  "work_logs": {"logs": 0, "hours": 0, "by_activity": [{"activity": "watering", "logs": 0, "hours": 0}]}
}
```

- An order counts once in `totals`, and once for each species it targets in `by_species`.
- `by_month` and `by_species` list only rows with data. `by_status` always lists all four statuses.
- `work_logs.by_activity` lists only activities with logs, most hours first.
- With `p_species`, `by_species` lists only that species, even when a matching order also targets others.

## Tokens

- `Authorization: Bearer <JWT>`, signed HS256 with `PGRST_JWT_SECRET`.
- Claims: `role`, `sub` (partner name), `jti`, `iat`, `exp`.
- Roles: `tengu_viewer` (Tengu's own web page) and `tengu_partner` (another platform). Both can only run the five functions.
- There is no anonymous role. The PostgREST login role is `authenticator`.
- `auth.check_token()` runs before each request (`db-pre-request`). It accepts only a `jti` in `auth.partner_token` that is
  not cancelled and whose role matches.

| Case | Status |
|---|---|
| Missing, expired or wrongly signed token | 401 |
| Cancelled or unknown `jti` | 403 |
| Any write, or any table | Refused (4xx) |

`tools/issue_token.py` has three commands: `issue --partner NAME --role ROLE --days N`, `list` and `cancel JTI`.
`issue` prints the token once. The token itself is never stored.

## Weedlinks connector

Optional. It runs only when both `WEEDLINKS_*` variables are set, and Tengu works fully without it.

`GET {WEEDLINKS_API_URL}/partner/species` with a bearer token returns:

```json
{"items": [{"botanical_name": "Lycium ferocissimum", "common_name": "African boxthorn", "weed_status": "Regionally controlled"}]}
```

It matches on `botanical_name`, updates `common_name` and `weed_status` of species Tengu already has, sets `source` to
`weedlinks`, and ignores every other species and field. On any error it changes nothing.

## Web page

The page is about work logs. It shows these exact labels:

- Filters: `Client`, `Site`, `Works`, and `Clear filters`
- Charts: `Hours by site`, `Hours by works`, `Hours by month`. Selecting a bar filters by it
- Tiles: `Work logs`, `Hours`, `Sites`, `Last work`
- Layers: `Work logs` and `Council areas`, shown at the start, then `Work orders` and `Weed sightings`, hidden at the start
- Always visible: `Sample data`

`gap` is returned by the API and is not on the page. Anything that shows it must describe it as illustrative. Sightings are a
sample of at most 600 records per species, so counts do not compare how common two species are.

`active_ingredient` stays in the database and is not returned by the API. Anything that shows it later must carry the words
"Example only, not application advice".

## Rules for everything in this repository

1. The repository is public. Write nothing that names a real client, water authority or contractor.
2. Work orders, sites, tasks and work logs are invented. Public data keeps its licence and credit.
3. No observer names, email addresses, tokens, passwords or machine paths.
4. Australian English.
