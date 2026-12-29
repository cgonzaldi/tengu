import { expect, test } from '@playwright/test';
import { fetchGatewayJson } from '../helpers/api';
import { pause } from '../helpers/pacing';
import { TenguPage } from '../pages/tengu';

interface Site { site_id: string; site_name: string; client_id: string; longitude: number | null }
interface Order { order_id: string; site_id: string; worked_on: string | null; species: string[] }
interface Log { order_id: string; worked_on: string; activity: string; hours: number }
interface Records { sites: Site[]; orders: Order[]; logs: Log[]; species: Record<string, { name: string }> }
interface Item { site_id: string; site_name: string; state: string; basis: string }

test.describe('Tengu user journeys', () => {
  let records: Records;
  let items: Item[];
  let logs: Array<Log & { site: Site; order: Order }>;

  const totalsOf = (rows: typeof logs) => ({
    logs: rows.length,
    hours: Math.round(rows.reduce((sum, log) => sum + log.hours, 0)),
    sites: new Set(rows.map((log) => log.site.site_id)).size,
  });

  test.beforeEach(async ({ request }) => {
    records = await fetchGatewayJson<Records>(request, 'records');
    items = (await fetchGatewayJson<{ items: Item[] }>(request, 'next_work')).items;
    const sites = new Map(records.sites.map((site) => [site.site_id, site]));
    const orders = new Map(records.orders.map((order) => [order.order_id, order]));
    logs = records.logs.map((log) => ({ ...log, order: orders.get(log.order_id)!, site: sites.get(orders.get(log.order_id)!.site_id)! }));
  });

  test('1. Open the page: next work comes first, orders before forecasts', async ({ page }) => {
    const tengu = new TenguPage(page);
    await page.goto('/');
    await expect(tengu.label()).toBeVisible();
    await expect(tengu.tab('Next work')).toHaveAttribute('aria-selected', 'true');
    for (const [label, state] of [['Overdue', 'overdue'], ['Due now', 'due_now'], ['Coming', 'coming']]) {
      expect(await tengu.tile(label)).toBe(items.filter((item) => item.state === state).length);
    }
    const titles = await tengu.panel().getByRole('region').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
    expect(titles).toEqual(['Asked for by a work order', 'Forecast from past visits']);
    await expect(tengu.items('Asked for by a work order').first()).toContainText(/\d{4} to \d/);
    await expect(tengu.items('Forecast from past visits').first()).toContainText(/Around .* give or take \d+ days?/);
    await expect(tengu.section('Forecast from past visits')).toContainText('Half of the tested dates were within');
    await pause(page, 2500);
  });

  test('2. Open a site: what is next, why, and what was asked for and done', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open();
    const first = items.find((item) => item.basis === 'order')!;
    await tengu.items('Asked for by a work order').first().click();
    await expect(tengu.filter('Site')).toHaveValue(first.site_id);
    await expect(tengu.panel().getByRole('heading', { level: 2, name: first.site_name })).toBeVisible();
    await expect(tengu.panel().getByRole('heading', { level: 2 })).toBeInViewport();
    const card = tengu.panel().getByRole('article').first();
    await expect(card).toContainText('From a work order');
    await expect(card.getByRole('list', { name: 'Why' })).toContainText('An order asks for this work');
    const rows = tengu.panel().getByRole('table', { name: 'Requested and done' }).locator('tbody tr');
    await expect(rows).toHaveCount(Math.min(15, records.orders.filter((order) => order.site_id === first.site_id).length));
    await pause(page, 1500);
    await tengu.panel().getByText('How good is the forecast?').click();
    await expect(tengu.panel().getByRole('table', { name: 'Forecast accuracy' }).locator('tbody tr')).toHaveCount(5);
    await expect(tengu.panel()).toContainText('not application advice');
    await pause(page, 2000);
    await tengu.clearFilters().click();
    await expect(tengu.section('Asked for by a work order')).toBeVisible();
    // From far down the list, the site still opens at its top.
    await tengu.items('Forecast from past visits').last().click();
    await expect(tengu.panel().getByRole('heading', { level: 2 })).toBeInViewport();
  });

  test('3. Work: totals match the API, and a bar in the histogram picks a site', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open('Work');
    expect(await tengu.totals()).toEqual(totalsOf(logs));
    const bars = tengu.bars('Hours by site');
    await expect(bars).toHaveCount(totalsOf(logs).sites);
    const highest = bars.first();
    const siteId = (await highest.getAttribute('data-key'))!;
    const hoursAt = (id: string) => logs.filter((log) => log.site.site_id === id).reduce((sum, log) => sum + log.hours, 0);
    expect(hoursAt(siteId)).toBe(Math.max(...records.sites.map((site) => hoursAt(site.site_id))));
    await highest.click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs.filter((log) => log.site.site_id === siteId)));
    await expect(tengu.filter('Site')).toHaveValue(siteId);
    await expect(highest).toHaveAttribute('aria-pressed', 'true');
    await expect(bars).toHaveCount(totalsOf(logs).sites);
    await pause(page, 1800);
    await highest.click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs));
  });

  test('4. Combine works, month and client, then clear everything', async ({ page }) => {
    const tengu = new TenguPage(page);
    const sample = logs[0];
    const month = sample.worked_on.slice(0, 7);
    await tengu.open('Work');
    await tengu.filter('Works').selectOption(sample.activity);
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs.filter((log) => log.activity === sample.activity)));
    await pause(page, 1200);
    await tengu.section('Hours by month').locator(`[data-key="${month}"]`).click();
    await tengu.filter('Client').selectOption(sample.site.client_id);
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs.filter((log) =>
      log.activity === sample.activity && log.worked_on.startsWith(month) && log.site.client_id === sample.site.client_id)));
    await pause(page, 1200);
    await tengu.clearFilters().click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs));
    await expect(tengu.clearFilters()).toHaveCount(0);
  });

  test('5. Chemicals: litres by ingredient, by site and by month', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open('Work');
    await expect(tengu.panel().getByRole('table', { name: 'Chemicals' })).toBeVisible();
    await expect(tengu.section('Chemicals')).toContainText('must not be added together');
    await expect(tengu.section('Chemicals')).toContainText('not application advice');
    await tengu.panel().getByRole('combobox', { name: 'Show' }).selectOption('glyphosate');
    await expect(tengu.section('Mix with glyphosate by site')).toBeVisible();
    await expect(tengu.bars('Mix with glyphosate by month').first()).toHaveAttribute('aria-label', /litres$/);
    await pause(page, 2000);
  });

  test('6. Species: choose one, and the filter follows to the other tabs', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open('Species');
    await expect(tengu.section('Is the land improving?')).toBeVisible();
    const bar = tengu.bars('Species at visits').first();
    const code = (await bar.getAttribute('data-key'))!;
    const visits = records.orders.filter((order) => order.worked_on && order.species.includes(code)).length;
    await expect(bar).toHaveAttribute('aria-label', `${records.species[code].name}: ${visits.toLocaleString('en-AU')} visits`);
    await bar.click();
    await pause(page, 1500);
    await tengu.tab('Work').click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs.filter((log) => log.order.species.includes(code))));
    await page.getByRole('button', { name: `Remove filter ${records.species[code].name}` }).click();
    await expect.poll(() => tengu.totals()).toEqual(totalsOf(logs));
  });

  test('7. Weather: 14 days, the credit and the example limits', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open('Weather');
    const rows = await tengu.panel().getByRole('table', { name: 'Working hours by day' }).locator('tbody tr').count();
    expect(rows).toBeGreaterThanOrEqual(12); // up to two days pass before a saved forecast is replaced
    await expect(tengu.panel().getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/');
    await tengu.panel().getByText('Limits used').first().click();
    await expect(tengu.panel()).toContainText('A qualified person must set them.');
    await pause(page, 2000);
  });

  test('8. Keyboard: arrow keys move between tabs and between bars', async ({ page }) => {
    const tengu = new TenguPage(page);
    await tengu.open();
    await tengu.tab('Next work').press('ArrowRight');
    await expect(tengu.tab('Species')).toBeFocused();
    await tengu.tab('Species').press('ArrowRight');
    const bars = tengu.bars('Hours by site');
    await bars.first().focus();
    await bars.first().press('ArrowRight');
    await expect(bars.nth(1)).toBeFocused();
    await bars.nth(1).press('Enter');
    await expect(bars.nth(1)).toBeFocused();
    await expect(bars.nth(1)).toHaveAttribute('aria-pressed', 'true');
  });

  test('10. A forecast that was never tested does not claim to be good', async ({ page }) => {
    const tengu = new TenguPage(page);
    await page.route('**/api/rpc/next_work', async (route) => {
      const answer = await (await route.fetch()).json();
      for (const row of answer.accuracy) Object.assign(row, { records: 0, simple_error: null, model_error: null, typical_error: null, method: 'simple' });
      await route.fulfill({ json: answer });
    });
    await tengu.open();
    await tengu.panel().getByText('How good is the forecast?').click();
    await expect(tengu.panel().getByRole('cell', { name: 'Not tested' })).toHaveCount(5);
    await expect(tengu.panel()).not.toContainText('Half of the tested dates');
  });

  test('9. When the API fails the page says so, and trying again works', async ({ page }) => {
    const tengu = new TenguPage(page);
    await page.route('**/api/rpc/records', (route) => route.fulfill({ status: 503, body: '{}' }));
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('Tengu could not load this view');
    await page.unroute('**/api/rpc/records');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(tengu.tab('Next work')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
