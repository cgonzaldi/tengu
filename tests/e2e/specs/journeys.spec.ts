import { expect, test } from '@playwright/test';
import { fetchGatewayJson, type GeoJsonFeatureCollection, type WorkLogProperties } from '../helpers/api';
import { pause } from '../helpers/pacing';
import { TenguPage } from '../pages/tengu';

const totalsOf = (logs: WorkLogProperties[]) => ({
  logs: logs.length,
  hours: Math.round(logs.reduce((sum, log) => sum + log.hours, 0)),
  sites: new Set(logs.map((log) => log.site_id)).size,
});

test.describe('Tengu user journeys', () => {
  let logs: WorkLogProperties[];

  test.beforeEach(async ({ request }) => {
    const reply = await fetchGatewayJson<GeoJsonFeatureCollection<WorkLogProperties>>(request, 'work_logs_geojson');
    logs = reply.features.map((feature) => feature.properties);
  });

  test('1. Open the page: work logs come first, and the totals match the API', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open();
    await expect(tengu.sampleDataLabel()).toBeVisible();
    await expect(tengu.map()).toBeVisible();
    await expect(tengu.layerToggle('Work logs')).toBeChecked();
    await expect(tengu.layerToggle('Council areas')).toBeChecked();
    await expect(tengu.layerToggle('Work orders')).not.toBeChecked();
    await expect(tengu.layerToggle('Weed sightings')).not.toBeChecked();
    expect(await tengu.totals()).toEqual(totalsOf(logs));
    await expect(tengu.bars('Hours by site')).toHaveCount(totalsOf(logs).sites);
    await pause(page, 2000);
  });

  test('2. Filter by client: totals, histogram and site list follow', async ({ page }) => {
    const tengu = new TenguPage(page);
    const client = logs[0].client;
    const expected = totalsOf(logs.filter((log) => log.client === client));
    await tengu.open();
    await pause(page, 1200);
    await tengu.filter('Client').selectOption(client);
    await expect.poll(() => tengu.totals()).toEqual(expected);
    await expect(tengu.bars('Hours by site')).toHaveCount(expected.sites);
    await expect(tengu.filter('Site').locator('option')).toHaveCount(expected.sites + 1);
    await pause(page, 1800);
  });

  test('3. Pick a site in the histogram, then clear it', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open();
    await pause(page, 1200);
    const highest = tengu.bars('Hours by site').first();
    const siteId = (await highest.getAttribute('data-key'))!;
    const hoursAt = (id: string) => logs.filter((log) => log.site_id === id).reduce((sum, log) => sum + log.hours, 0);
    expect(hoursAt(siteId)).toBe(Math.max(...logs.map((log) => hoursAt(log.site_id))));

    await highest.click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs.filter((log) => log.site_id === siteId)));
    await expect(tengu.filter('Site')).toHaveValue(siteId);
    await expect(highest).toHaveAttribute('aria-pressed', 'true');
    await expect(tengu.bars('Hours by site')).toHaveCount(totalsOf(logs).sites);
    await pause(page, 1800);

    await highest.click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs));
    await pause(page, 1000);
  });

  test('4. Combine works, month and client, then clear everything', async ({ page }) => {
    const tengu = new TenguPage(page);
    const sample = logs[0];
    await tengu.open();
    await tengu.filter('Works').selectOption(sample.activity);
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs.filter((log) => log.activity === sample.activity)));
    await pause(page, 1500);
    await tengu.chart('Hours by month').locator(`[data-key="${sample.month}"]`).click();
    await tengu.filter('Client').selectOption(sample.client);
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs.filter((log) =>
      log.activity === sample.activity && log.month === sample.month && log.client === sample.client)));
    await pause(page, 1500);
    await tengu.clearFilters().click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs));
    await expect(tengu.clearFilters()).toBeDisabled();
    await pause(page, 1000);
  });
});
