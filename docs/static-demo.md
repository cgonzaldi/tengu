# Static demo for Cloudflare Pages

The public demo is a dated snapshot. Visitors can download every file. The intended launch address is [demo.shinrinyoku.tech](https://demo.shinrinyoku.tech). Check the address after deployment before promoting it.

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

## Configure and release

Create a Direct Upload Pages project named tengu-demo with main as the production branch. Configure two protected GitHub environments named demo-review and demo-production. Require manual reviewers for both, restrict deployments to main and use environment secrets only. Each environment needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN with Pages Edit limited to the relevant account. Do not provide DNS credentials to CI.

Run Tengu static demo from Actions on main. Download the tengu-static artefact and complete the local review before approving demo-review. Preview URLs are public. Check the preview on desktop, tablet and phone. Confirm the panel and map work with the build stack offline. Approve demo-production to deploy the same artefact. Each run expires its artefact after seven days. A new run requires a new review.

In Pages custom domains add demo.shinrinyoku.tech, then confirm the demo CNAME points to the assigned Pages hostname. Preserve other DNS records. Wait for valid HTTPS. Configure a Cloudflare redirect for the exact production pages.dev hostname to https://demo.shinrinyoku.tech preserving path and query. Keep preview hostnames outside this rule. Test the custom domain, refresh, links and the redirect. Update the README launch status only once verified.

For rollback select a previous successful production deployment in Pages. Check the snapshot date and all four tabs after rollback. If data was exposed, unpublish affected deployments including previews and handle it as an incident. A rollback alone does not remove earlier URLs.

[Pages Direct Upload](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/) · [Custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Rollback](https://developers.cloudflare.com/pages/configuration/rollbacks/)
