import { expect, test } from '@playwright/test';
import { fetchGatewayJson, type SummaryResponse } from '../helpers/api';
import { pause } from '../helpers/pacing';
import { TenguPage } from '../pages/tengu';

test.describe('Tengu user journeys', () => {
  test('1. Open the map: layers, tiles and Sample data label are visible', async ({ page, request }) => {
    const tengu = new TenguPage(page);
    const summary = await fetchGatewayJson<SummaryResponse>(request, 'summary');

    await tengu.open();
    await pause(page, 1400);

    await expect(tengu.sampleDataLabel()).toBeVisible();
    await expect(tengu.map()).toBeVisible();

    await expect(tengu.layerToggle('Council areas')).toBeVisible();
    await expect(tengu.layerToggle('Weed sightings')).toBeVisible();
    await expect(tengu.layerToggle('Work orders')).toBeVisible();

    await expect(tengu.ordersByMonthChart()).toBeVisible();
    await expect(tengu.ordersByStatusChart()).toBeVisible();

    const tiles = await tengu.readAllTiles();
    expect(tiles).toEqual(summary.totals);

    // Briefly toggle sightings off and back on so a viewer can see the layers respond.
    await tengu.layerToggle('Weed sightings').uncheck();
    await pause(page, 800);
    await tengu.layerToggle('Weed sightings').check();
    await pause(page, 1200);
  });

  test('2. Filter by species: totals change and match the API', async ({ page, request }) => {
    const tengu = new TenguPage(page);
    const baseline = await fetchGatewayJson<SummaryResponse>(request, 'summary');
    const candidate = baseline.by_species.find(
      (s) => s.orders !== baseline.totals.orders || s.sightings !== baseline.totals.sightings,
    );
    expect(candidate).toBeDefined();

    const filtered = await fetchGatewayJson<SummaryResponse>(request, 'summary', {
      p_species: candidate!.species_code,
    });

    await tengu.open();
    await pause(page, 1200);

    const beforeTiles = await tengu.readAllTiles();
    expect(beforeTiles).toEqual(baseline.totals);

    await tengu.selectSpecies(candidate!.common_name);
    await expect
      .poll(async () => tengu.readAllTiles(), { timeout: 10_000 })
      .toEqual(filtered.totals);
    await pause(page, 1600);

    const afterTiles = await tengu.readAllTiles();
    expect(afterTiles).not.toEqual(beforeTiles);

    await tengu.clearSpecies();
    await expect
      .poll(async () => tengu.readAllTiles(), { timeout: 10_000 })
      .toEqual(baseline.totals);
    await pause(page, 1000);
  });

  test('3. Choose a council: its totals match the API', async ({ page, request }) => {
    const tengu = new TenguPage(page);
    const baseline = await fetchGatewayJson<SummaryResponse>(request, 'summary');
    const candidate = baseline.by_council.find((c) => c.orders > 0 && c.sightings > 0) ?? baseline.by_council[0];
    expect(candidate).toBeDefined();

    const filtered = await fetchGatewayJson<SummaryResponse>(request, 'summary', {
      p_council: candidate.lga_code,
    });

    await tengu.open();
    await pause(page, 1200);

    await tengu.selectCouncil(candidate.lga_name);
    await expect
      .poll(async () => tengu.readAllTiles(), { timeout: 10_000 })
      .toEqual(filtered.totals);
    await pause(page, 1600);

    expect(await tengu.readTileValue('Orders')).toBe(candidate.orders);
    expect(await tengu.readTileValue('Open orders')).toBe(candidate.open_orders);
    expect(await tengu.readTileValue('Sites')).toBe(candidate.sites);
    expect(await tengu.readTileValue('Sightings')).toBe(candidate.sightings);

    await tengu.clearCouncil();
    await expect
      .poll(async () => tengu.readAllTiles(), { timeout: 10_000 })
      .toEqual(baseline.totals);
    await pause(page, 1000);
  });

  test('4. Compare the gap: council with the highest gap is found and described as illustrative', async ({
    page,
    request,
  }) => {
    const tengu = new TenguPage(page);
    const summary = await fetchGatewayJson<SummaryResponse>(request, 'summary');
    const ranked = [...summary.by_council]
      .filter((c): c is typeof c & { gap: number } => c.gap !== null)
      .sort((a, b) => b.gap - a.gap);
    expect(ranked.length).toBeGreaterThan(0);

    const highest = ranked[0];

    await tengu.open();
    await pause(page, 1400);

    await expect(tengu.gapSectionText().first()).toBeVisible();
    await expect(tengu.gapTable()).toBeVisible();
    await expect(tengu.gapTable()).toContainText(highest.lga_name);
    await expect(tengu.gapHighlight()).toContainText(highest.lga_name);
    await expect(tengu.gapHighlight()).toContainText(/illustrative/i);

    await tengu.gapHighlight().scrollIntoViewIfNeeded();
    await pause(page, 1400);

    await tengu.selectCouncil(highest.lga_name);
    await expect
      .poll(async () => tengu.readTileValue('Sightings'), { timeout: 10_000 })
      .toBe(highest.sightings);
    await expect(tengu.readTileValue('Orders')).resolves.toBe(highest.orders);
    await pause(page, 1600);
  });

  test('5. See the work logs: hours by activity match the API', async ({ page, request }) => {
    const tengu = new TenguPage(page);
    const text = ({ logs, hours }: SummaryResponse['work_logs']) =>
      logs ? `${logs.toLocaleString('en-AU')} work logs, ${hours.toLocaleString('en-AU')} hours.` : 'No work logs match these filters.';
    const all = await fetchGatewayJson<SummaryResponse>(request, 'summary');
    const council = all.by_council.find((c) => c.orders > 0)!;
    const one = await fetchGatewayJson<SummaryResponse>(request, 'summary', { p_council: council.lga_code });

    await tengu.open();
    await expect(tengu.layerToggle('Work logs')).toBeChecked();
    await expect(tengu.hoursByActivityChart()).toContainText(text(all.work_logs));
    await tengu.hoursByActivityChart().scrollIntoViewIfNeeded();
    await pause(page, 1600);

    await tengu.selectCouncil(council.lga_name);
    await expect(tengu.hoursByActivityChart()).toContainText(text(one.work_logs));
    await pause(page, 1600);
  });
});
