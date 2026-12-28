# Weedlinks connector

Run `python -m integrations.weedlinks` from the project root with `DATABASE_URL`,
`WEEDLINKS_API_URL` and `WEEDLINKS_API_TOKEN` in the environment. Use a database
account authorised to update `geo.species`. The connector is disabled when either
Weedlinks variable is absent.

The connector reads `/partner/species` and updates existing species by exact
botanical name. Additional fields and unknown species are ignored. A failed
request, invalid response or failed update leaves the database unchanged.
