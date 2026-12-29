// How the panel and the map work together. The first group uses the mock's record of calls, the second the real GeoLibre.
import { expect, test, type Page } from '@playwright/test';
import { fetchGatewayJson } from '../helpers/api';
import { TenguPage } from '../pages/tengu';

const isMock = !process.env.BASE_URL;

interface Host { layers: Array<{ id: string; visible: boolean; features?: number }>; moves: number; select(site: string): void }
const host = (page: Page) => page.evaluate(() => {
  const { layers, moves } = (window as unknown as { host: Host }).host;
  return { shown: layers.filter((layer) => layer.visible).map((layer) => layer.id), counts: Object.fromEntries(layers.map((layer) => [layer.id, layer.features])), moves };
});

test.describe('Panel calls to the map', () => {
  test.skip(!isMock, 'needs the mock host');

  test('each tab shows its own layer', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open();
    for (const [tab, layer] of [['Species', 'sightings'], ['Work', 'logs'], ['Weather', 'next'], ['Next work', 'next']] as const) {
      await tengu.tab(tab).click();
      expect((await host(page)).shown).toEqual(['councils', layer]);
    }
  });

  test('filters reach the layers, and clearing restores them', async ({ page, request }) => {
    const tengu = new TenguPage(page);
    const all = await fetchGatewayJson<{ features: Array<{ properties: { activity: string } }> }>(request, 'work_logs_geojson');
    const activity = all.features[0].properties.activity;
    await tengu.open('Work');
    await tengu.filter('Works').selectOption(activity);
    await expect.poll(async () => (await host(page)).counts.logs).toBe(all.features.filter((f) => f.properties.activity === activity).length);
    await tengu.clearFilters().click();
    await expect.poll(async () => (await host(page)).counts.logs).toBe(all.features.length);
  });

  test('a site picked in the panel moves the map, and one picked on the map does not', async ({ page, request }) => {
    const tengu = new TenguPage(page);
    const { sites } = await fetchGatewayJson<{ sites: Array<{ site_id: string; longitude: number | null }> }>(request, 'records');
    await tengu.open();
    await page.evaluate((site) => (window as unknown as { host: Host }).host.select(site), sites[1].site_id);
    await expect(tengu.filter('Site')).toHaveValue(sites[1].site_id);
    expect((await host(page)).moves).toBe(0);
    await tengu.filter('Site').selectOption(sites[0].site_id);
    expect((await host(page)).moves).toBe(1);
    await tengu.filter('Site').selectOption(sites.find((site) => site.longitude === null)!.site_id);
    expect((await host(page)).moves).toBe(1);
    await expect(tengu.panel()).toContainText('No location');
  });
});

test.describe('Real GeoLibre', () => {
  test.skip(isMock, 'needs the running stack');

  test('shows its own menus, the five layers and the SYT colours', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open();
    for (const menu of ['Project', 'Edit', 'View', 'Processing']) await expect(page.getByRole('button', { name: menu, exact: true }).first()).toBeVisible();
    for (const layer of ['Next work', 'Work logs', 'Work orders', 'Weed sightings', 'Council areas']) await expect(page.getByText(layer, { exact: true }).first()).toBeVisible();
    const colour = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim());
    expect(colour).toBe('150.0 32.9% 27.5%');
  });

  test('a click on a map point opens its site', async ({ page, request }) => {
    const tengu = new TenguPage(page);
    const { items } = await fetchGatewayJson<{ items: Array<{ site_id: string; basis: string; longitude: number | null }> }>(request, 'next_work');
    const first = items.find((item) => item.basis === 'order' && item.longitude !== null)!;
    await tengu.open();
    // Choosing the site centres the map on it, so the point is in the middle of the map.
    await tengu.filter('Site').selectOption(first.site_id);
    await page.waitForTimeout(3000);
    await tengu.clearFilters().click();
    await expect(tengu.filter('Site')).toHaveValue('');
    const box = (await page.locator('canvas.maplibregl-canvas').first().boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(tengu.filter('Site')).not.toHaveValue('');
  });
});
