# Data sources and third-party licences

This document lists the public datasets and open-source software components used by Tengu, together with each source licence checked directly at its publisher.

For actual downloaded record counts, file checksums, and retrieval dates, refer to `data/public/manifest.json`. Do not estimate counts from this file.

## Public datasets

### Australian Bureau of Statistics — Local Government Areas 2025

- **Content:** Council area boundary polygons (ASGS Edition 3, Non-ABS Structures, Local Government Areas 2025 release).
- **Release date:** 22 July 2025.
- **Publisher:** Australian Bureau of Statistics (ABS), Commonwealth of Australia.
- **Licence:** Creative Commons Attribution 4.0 International (`CC BY 4.0`).
- **Source page:** [ABS ASGS Edition 3 — Access and downloads](https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-3-july-2021-june-2026/access-and-downloads)
- **Copyright notice:** [ABS copyright and Creative Commons policy](https://www.abs.gov.au/about/legislation-and-policies/copyright)
- **Licence text:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Notes:** The CC BY 4.0 licence excludes the Commonwealth Coat of Arms, the ABS logo, trade marks, unit record data, and third-party material. Council boundaries in Tengu are used as approximations of gazetted local government areas.

### Atlas of Living Australia — Weed occurrence records

- **Content:** Species sighting points (`geo.sighting`).
- **Publisher:** Atlas of Living Australia (ALA), operated by CSIRO, aggregating datasets from museums, herbaria, government agencies, universities, and citizen science providers.
- **Licence:** Determined per record by its original data provider. Tengu stores each record's `provider`, `licence`, and `source_url`, keeping only records licensed under `CC-BY` (Creative Commons Attribution) or `CC0` (Creative Commons Zero public domain dedication).
- **Terms of use:** [ALA Terms of Use](https://www.ala.org.au/terms-of-use/)
- **Licence references:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **Notes:** Data providers retain ownership of contributed records, and their specific terms take precedence over general ALA site terms. Observer names and email addresses are excluded from Tengu.

### Invented sample records

Work orders, sites, tasks, chemicals, weed cover, work logs, and operator details (`Cristobal-Eco-Lab`) are invented for demonstration and testing. They are not drawn from any real council, water authority, contractor, or field survey.

## Open-source software components

| Component | Role in Tengu | Licence | Source |
|---|---|---|---|
| PostgreSQL 17 | Relational database engine | PostgreSQL Licence (permissive, BSD-style) | [PostgreSQL licence](https://www.postgresql.org/about/licence/) |
| PostGIS | Spatial database extension for PostgreSQL | GNU General Public License v2.0 or later (`GPL-2.0-or-later`) | [PostGIS FAQ — licensing](https://postgis.net/documentation/faq/general/#license) and [PostGIS source repository](https://github.com/postgis/postgis) |
| PostgREST | HTTP REST API server over PostgreSQL functions | MIT License | [PostgREST LICENSE](https://github.com/PostgREST/postgrest/blob/main/LICENSE) |
| GeoLibre | Interactive web map workspace (`geolibre` service) | MIT License | [GeoLibre LICENSE](https://github.com/opengeos/GeoLibre/blob/main/LICENSE) |
| scikit-learn, NumPy | Forecast models (`worker` service) | BSD-3-Clause License | [scikit-learn repository](https://github.com/scikit-learn/scikit-learn), [NumPy repository](https://github.com/numpy/numpy) |
| MapLibre GL JS | WebGL map renderer used by GeoLibre | BSD-3-Clause License | [MapLibre GL JS repository](https://github.com/maplibre/maplibre-gl-js) |

Using PostGIS to store data and serve SQL queries does not place application code under the GPL; the copyleft obligations apply only if PostGIS source code itself is modified and distributed.

## Basemap

Tengu's project opens with the OpenFreeMap Positron style:

- **OpenFreeMap software:** MIT License — [OpenFreeMap repository](https://github.com/hyperknot/openfreemap).
- **OpenStreetMap underlying map data:** Open Data Commons Open Database License v1.0 (`ODbL`) — [OpenStreetMap copyright](https://www.openstreetmap.org/copyright).
- **OpenMapTiles schema and styles:** Creative Commons Attribution 4.0 (`CC BY 4.0`) — [OpenMapTiles](https://openmaptiles.org/).

When a map displays OpenFreeMap tiles, keep the visible map attribution (`© OpenFreeMap © OpenMapTiles © OpenStreetMap contributors`).

## Project documents and test fixtures

- The Tengu source code is licensed under the [MIT License](../LICENSE).
- The Tengu name and logo belong to Shinrinyoku Tech (SYT).
- Test fixture data under `tests/e2e/mock/` is synthetic and contains no public or private survey records.

## Weather

Live forecast from [Open-Meteo.com](https://open-meteo.com/), CC BY 4.0. It is read at run time and is not stored in this repository. The free
service is for non-commercial use.
