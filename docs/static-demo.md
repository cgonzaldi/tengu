# Static edition

The static edition is a dated snapshot with invented data. Anyone who receives it can download every file. It is not published today.

## Build in isolation

Use a fresh clone of the public repository on Linux with Node 22, Docker Compose v2, OpenSSL, curl and Bash. Ports 15436, 18502 and 18503 must be free. Run from the project root.

```sh
node --test demo/export.test.mjs
bash demo/build.sh
npx --yes http-server@14.1.1 dist -a 127.0.0.1 -p 8788 -c-1
```

In another terminal run the browser checks.

```sh
npm ci --prefix tests/e2e
(cd tests/e2e && npx playwright install chromium)
node tests/e2e/demo-smoke.mjs
```

Server mode is unchanged. The build sets TENGU_MODE=static for the sample generator, creates a disposable Compose project with random passwords, simulates weather, runs the forecast and exports through the read-only gateway. The build removes only that project's containers and volumes on exit. Use a fresh checkout for the next build. Do not run the exporter against an existing gateway.

The generator aims for 150 sites, eight fictional clients, three years of history and about 4,000 orders. Log counts follow task frequency, at about 11,000. The task, visit and effort weights are illustrative. No private dataset is required or loaded. The manifest lists actual counts, source credits, snapshot date and file checksums. Treat dates as relative to the snapshot, including the next visit and weather tabs.

The build leaves out GeoLibre's SQL (DuckDB) and notebook files. Two of them are over the 25 MiB file limit of Cloudflare Pages. It also turns off adding data, processing and the plugin list. The map tiles from OpenFreeMap are the only requests to another site.

## Review before any public upload

1. Keep any authorised private comparison entirely on the local computer. Use the existing coded records response shape with sites, orders and logs. Keep that file outside the checkout, outside synchronised folders and out of CI.
2. Extract the candidate build into dist in a separate clean checkout. From its root run `node demo/review.mjs /absolute/path/to/local-records.json`. It checks collisions, then says whether broad rounded patterns are similar: quarters, crew hours, days between visits and the most common activity. Groups with few sites are left out. Add `--values` to see the rounded values. Never share them. Check independent fictional site and visit locations for proximity to private sites. A collision blocks publication. Change `DEMO_SEED` in `pipeline/generate.py` and repeat the review. Each site has two fixed work areas, so the locations stay the same from one build to the next.
3. Check for recognisable names, unusual combinations, distinctive work histories, free text and location patterns manually. The automated checks are partial. Check the data licences and sample labels. Adjust only broad generator assumptions if necessary, then rebuild and review the new candidate.
4. Confirm the site detail, totals, work filters, simulated weather and forecasts against the sample build. Check attribution and browser requests. No private endpoints, partner tokens or live weather calls are expected.

The *Static build* workflow in GitHub Actions makes the same files and keeps them for seven days. It publishes nothing.
