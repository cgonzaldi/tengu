# Tengu contract, version 1

Tengu is an open-source map platform on PostGIS by Shinrinyoku Tech (SYT). This file is the shared agreement
between everyone building it. Change it only through the integrator. If something is wrong or missing, report it.

One Tengu serves **one environmental company**. It shows and analyses the data the company sends. It does not create, assign
or close work orders. A client is only an ID in the company's own system.

Tengu is independent. Other platforms connect to it through its API with a token. Weedlinks is the first partner.

## Services

All ports are bound to `127.0.0.1`.

| Service | Port | What it is |
|---|---|---|
| `web` | 8502 | Gateway: GeoLibre with the Tengu panel at `/`, and the Tengu API at `/api/`. It adds the viewer token on the server side |
| `geolibre` | none | The map engine. Reached only through `web` |
| `seed` | none | Loads the open data, and the sample when `TENGU_DATA` is `sample`. Prepares the viewer token, then exits |
| `worker` | none | Every three hours: reads the weather, then makes the forecast again |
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

| Optional setting | Meaning |
|---|---|
| `TENGU_DATA` | `sample` (default) loads the invented sample. `company` starts empty and takes one company's data |
| `TENGU_LABEL` | The label shown with company data |
| `TENGU_WEB_PORT`, `TENGU_API_PORT`, `TENGU_DB_PORT` | Other ports, to run a second Tengu on the same machine. Also give it its own name, with `docker compose -p NAME` |
| `TENGU_WEATHER` | `off` stops the calls to Open-Meteo |
| `OPEN_METEO_FORECAST_URL`, `OPEN_METEO_API_KEY` | A company's own Open-Meteo plan |
| `TENGU_COUNCILS` | Another council boundary file, with the same fields as `data/public/councils.geojson` |

A database holds the sample or a company's data, never both. `seed` refuses to change one into the other.

## Database

Schemas: `geo` (tables, not exposed), `api` (functions, exposed), `auth` (tokens, not exposed). Geometry is EPSG:4326.
Days and working hours (7 am to 5 pm) are in Melbourne time.
SQL files in `db/` are numbered and run in order when the database is first created.

| Table | Columns |
|---|---|
| `geo.lga` | `lga_code` text key, `lga_name`, `geom` MultiPolygon |
| `geo.species` | `species_code` text key, `common_name`, `botanical_name` unique, `weed_status` null, `source` |
| `geo.sighting` | `sighting_id` text key, `species_code`, `lga_code`, `observed_on` date, `provider`, `licence`, `source_url`, `geom` Point |
| `geo.site` | `site_id` text key, `site_name`, `asset_type` null, `lga_code` null, `geom` Point null, `client_id` |
| `geo.work_order` | `order_id` text key, `site_id`, `operator`, `order_type`, `scheduled_on` date, `status`, `description` null, `project_id` null, `due_on` null, `requested_hours` null, `frequency_months` null, `techniques` list, `geom` Point null, `location_source` null |
| `geo.work_order_species` | `order_id`, `species_code`, both as key |
| `geo.work_order_task` | `order_id`, `task_no`, `task_type`, `active_ingredient` null. Key is `order_id`, `task_no` |
| `geo.work_log` | `log_id` text key, `order_id`, `worked_on` date, `activity`, `people`, `hours`, `note` null, `geom` Point null |
| `geo.work_log_species` | `log_id`, `species_code`, both as key, `cover_pct` null |
| `geo.chemical_use` | `use_id` text key, `order_id`, `log_id` null, `used_on` date, `ingredient`, `mix_l`, `rate_per_l` null, `rate_unit` null, `product_amount` (worked out) |
| `geo.instance` | One row: `sample_data`, `label`, `complete_until` null |
| `geo.weather_hour` | `lga_code`, `starts_at`, both as key, `temperature_c`, `rain_mm`, `rain_chance`, `wind_kmh`, `gust_kmh`, `saved_at` |
| `geo.day_rule` | Limits for choosing a day: one row for each spraying and cutting technique, and `any` for the rest. `dry_hours_after` is 0, 2 or 4 |
| `geo.forecast` | One row for each site and contract: `next_on`, `hours`, `mix_l`, `species`, `techniques` |
| `geo.forecast_accuracy` | One row for each output: method used, errors, test period |
| `auth.partner_token` | `jti` uuid key, `partner`, `role`, `issued_at`, `expires_at`, `cancelled_at` null |

Allowed values:

- `asset_type`: `waterway`, `wetland`, `drain`, `retarding_basin`, `treatment_plant`, `pump_station`
- `status`: `planned`, `in_progress`, `completed`, `cancelled`. **Open** means `planned` or `in_progress`
- `task_type`: `spray`, `cut_and_paint`, `hand_removal`, `slashing`, `planting`, `litter_removal`, `watering`, `brushcutting`,
  `spray_and_hand_weed`, `woody_weed_control`, `site_preparation`, `site_maintenance`
- `activity`: `chemical_spray`, `brushcutting`, `hand_weeding`, `cut_and_paint`, `planting`, `litter_removal`, `watering`,
  `slashing`, `spray_and_hand_weed`, `woody_weed_control`, `site_preparation`, `site_maintenance`, `support`, `other`
- `techniques`: any `activity` except `support` and `other`
- `location_source`: `work_order`, `project`, `site`. Empty when the location is not known
- `rate_unit`: `ml` or `g`
- `order_type`: `planned_maintenance`, `reactive`, `capital_works`
- `client_id`: any ID. `Cristobal-Eco-Lab` in the sample
- `operator`: the company. `Cristobal-Eco-Lab`, an invented company, in the sample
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

`GET /rpc/<function>`, or `/api/rpc/<function>` through the web gateway. All functions return JSON, and all are read-only except
`import_data`. The web gateway serves the read-only ones.

The first five functions take the same optional filters:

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

**`work_orders_geojson`**: FeatureCollection of points at the order, or at its site. Orders with no known location are left out,
and `summary` counts them. Properties: `site_id`, `client_id`, `project_id`, `due_on`, `requested_hours`, `frequency_months`,
`techniques` (text), `hours` (logged), `location_source`, `order_id`, `site_name`, `asset_type`,
`lga_code`, `lga_name`, `scheduled_on`, `month` (`YYYY-MM`), `order_type`, `status`, `species` and `tasks` (text joined
with `, `, common names and task types), `description`, `operator`.

**`work_logs_geojson`**: FeatureCollection of points at the work area, near the site. One log is one activity on one day.
Properties: `log_id`, `order_id`, `worked_on`, `month` (`YYYY-MM`), `activity`, `activity_name` (for display), `people`,
`hours` (all people together), `note`, `site_id`, `client_id`, `site_name`, `asset_type`, `lga_code`, `lga_name`, `species`, `operator`.

**`summary`**:

```json
{
  "sample_data": true,
  "data_label": "Sample data",
  "orders_without_location": 0,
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

**`chemicals`**: also takes `p_site`. Returns `notice`, `by_ingredient`, `by_month` and `by_site`. Each row has `ingredient`,
`uses`, `orders`, `mix_l`, `product_ml`, `product_g` and `uses_without_rate`. The dates apply to `used_on`.

- `mix_l` is litres of mix. Do not add it across ingredients: one tank often holds a herbicide, a dye and a surfactant.
- `product_ml` and `product_g` are the mix multiplied by the mixing rate. Uses with no rate are counted, not guessed.

**`site_detail`**: takes `p_site`. Returns `notice`, `site`, `visits` (one for each order: what was asked for, dates, hours,
activities, techniques, species and chemicals), `species` (with the number of orders) and `cover` (weed cover, when recorded).
An unknown site gives `site: null` and empty lists.

**`next_work`**: takes `p_council` and `p_site`. Returns `items`, one for each site and contract, most urgent first, with
`accuracy`, `records_complete_until`, `notice`, `limits_note`, `made_at` and `weather` (the credit). Each item has:

- `basis`: `order` when an open order sets the date, or `forecast` from past visits
- `state`: `overdue`, `due_now`, `check_records` (the expected date has passed, and the work may be done but not recorded), `coming`,
  or `may_have_ended` (no visit for a long time)
- `from_on`, `next_on`, `to_on`, `hours`, `requested_hours`, `mix_l`, `species` and `techniques` with their `chance`. When the order names them, they are
  the order's own and `chance` is null
- `best_day` with `day_reason`, and `why`: the reasons in words

**`weather`**: takes `p_council`. Returns `credit`, `limits`, `limits_note` and `days`: temperature, rain and wind for each council and
day, and the good working hours for each technique.

**`next_work_geojson`**: next work as points, for the map, with the most urgent last so it is drawn on top. It leaves out sites with
no location and `may_have_ended`. `group` is `Due or overdue`, `Coming` or `Check the records`.

**`records`**: every site, order and log in a short form, and chemicals by order, month and ingredient, with `species` names, `label`, `complete_until` and
`chemical_notice`. Records with no location are included, so its totals are complete. An order's `mix_l` adds the largest
ingredient of each day. Records do not number the tanks, so a day with several different tanks is counted low.

Anything that shows weather must show the credit with its link when it has one (simulated weather has none), and `limits_note` with any suitable day.

Anything that shows chemicals must show `notice` with them. In `records` it is called `chemical_notice`.

## Sending company data

`POST /rpc/import_data` on the API port, with the company token and `Content-Type: application/json`. It works only when
`TENGU_DATA` is `company`.

```json
{
  "sites": [{"site_id": "A", "site_name": "Site A", "client_id": "C1", "longitude": 144.96, "latitude": -37.81}],
  "orders": [{"order_id": "O1", "site_id": "A", "order_type": "planned_maintenance", "status": "completed",
              "scheduled_on": "2026-03-01", "due_on": "2026-03-31", "requested_hours": 12.5, "frequency_months": 3,
              "requested": ["spray"], "techniques": ["chemical_spray"], "species": ["Acer negundo"], "location_source": "site"}],
  "logs": [{"log_id": "L1", "order_id": "O1", "worked_on": "2026-03-04", "activity": "chemical_spray", "people": 2, "hours": 9.25,
            "species": [{"name": "Acer negundo", "cover_pct": 12.5}]}],
  "chemicals": [{"use_id": "U1", "order_id": "O1", "log_id": "L1", "used_on": "2026-03-04", "ingredient": "glyphosate",
                 "mix_l": 50, "rate_per_l": 5, "rate_unit": "ml"}]
}
```

- Each list is optional. The four parts are saved in this order, so one call can hold a site and its orders.
- A record sent again **replaces** the earlier one, including the fields left out. Sending the same batch twice changes nothing.
- One error refuses the whole batch with 400. The message names the part, the row and the reason.
- Dates are `YYYY-MM-DD`. Coordinates are in degrees (EPSG:4326). Unknown fields are refused.
- Also accepted: `asset_type` and `council` (its name, used when the site has no coordinates) on a site; `project_id`, `description`,
  `longitude` and `latitude` on an order; `note`, `longitude` and `latitude` on a log.
- `"location_source": "site"` places an order at its site. With neither that nor coordinates, the order has no location.
- Species are botanical names. A new name is added to the species list.
- `"complete_until": "2026-03-31"` beside the four lists says how far the records are complete. The forecast is tested up to that date.
- The answer counts the records `added` and `replaced` in each part.

## Forecast

`pipeline/forecast.py` learns only from the site's own past visits. It never sees the future: each past visit is forecast only from
work recorded before it.

1. The last 180 days of complete records are the test. The 180 days before them choose the best simple rule, such as "the same as the last visit".
2. A model is trained on everything before the test, and both are measured on the test.
3. The model is used only when it is clearly better: it must win in at least 97 of 100 random samples of the sites. Otherwise the simple rule is used.
4. With fewer than 200 past visits to train on, or 50 to test on, only simple rules are used.

`geo.forecast_accuracy` keeps both errors, so the page can always show them. For dates, hours and litres the error is the average distance.
For species and techniques it is the share of guesses and facts that do not agree.

The forecast says what was usually done. It does not say what works best.

## Tokens

- `Authorization: Bearer <JWT>`, signed HS256 with `PGRST_JWT_SECRET`.
- Claims: `role`, `sub` (partner name), `jti`, `iat`, `exp`.
- Roles: `tengu_viewer` (Tengu's own web page) and `tengu_partner` (another platform) can only run the read-only functions.
  `tengu_company` can also run `import_data`. Only one company token is active at a time, never one for each client.
- There is no anonymous role. The PostgREST login role is `authenticator`.
- `auth.check_token()` runs before each request (`db-pre-request`). It accepts only a `jti` in `auth.partner_token` that is
  not cancelled and whose role matches.

| Case | Status |
|---|---|
| Missing, expired or wrongly signed token | 401 |
| Cancelled or unknown `jti` | 403 |
| Any write except the company's `import_data`, or any table | Refused (4xx) |
| Company data sent to a Tengu that holds the sample | 409 |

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

The page is GeoLibre with the Tengu panel. The panel shows these exact labels:

- Tabs: `Next work`, `Species`, `Work`, `Weather`. Each tab shows its own map layer
- Filters: `Client`, `Site`, `Works`, and `Clear filters`. A species or a month chosen in a chart is also a filter
- Layers: `Next work`, `Work logs`, `Work orders`, `Weed sightings`, `Council areas`
- Always visible: the data label. `Sample data` for the sample, or `TENGU_LABEL` for a company's data

`gap` is returned by the API and is not on the page. Anything that shows it must describe it as illustrative. Sightings are a
sample of at most 600 records per species, so counts do not compare how common two species are.

`active_ingredient` of a task stays in the database and is not returned by the API. `chemicals` and `site_detail` return
`notice`, which must be shown with any chemical.

## Rules for everything in this repository

1. The repository is public. Write nothing that names a real client, water authority or contractor.
2. Work orders, sites, tasks, work logs and chemical records are invented. A company's data never enters this repository. Public data keeps its licence and credit.
3. No observer names, email addresses, tokens, passwords or machine paths.
4. Australian English.
