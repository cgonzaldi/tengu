// Takes the pictures for the documentation from a running Tengu. Only the invented sample may appear in them.
import { chromium } from '@playwright/test';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8502';
const summary = await (await fetch(`${base}/api/rpc/summary`)).json();
if (summary.sample_data !== true) throw new Error('This Tengu does not hold the sample. No pictures were taken.');

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const shoot = async (name) => {
  await page.mouse.move(5, 500); // no hover hint in the picture
  await page.waitForTimeout(3500); // map tiles
  await page.screenshot({ path: new URL(`../../docs/images/${name}.png`, import.meta.url).pathname });
};
await page.goto(base);
await page.locator('.tengu .item').first().waitFor({ timeout: 30_000 });
await shoot('next-work');
await page.getByRole('region', { name: 'Forecast from past visits' }).getByRole('listitem').getByRole('button').first().click();
await shoot('site');
await page.getByRole('button', { name: 'Clear filters' }).click();
await page.goto(base);
await page.getByRole('tab', { name: 'Work', exact: true }).click();
await shoot('work');
await browser.close();
