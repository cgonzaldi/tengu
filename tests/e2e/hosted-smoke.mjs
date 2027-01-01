// Opens the hosted page in a browser. Fails on a blocked script, a missing file or a call to an unexpected site.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:18702';
const allowed = new Set([new URL(url).host, 'tiles.openfreemap.org']);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('console', (message) => {
  if (/content security policy/i.test(message.text())) problems.push(message.text().slice(0, 300));
});
page.on('pageerror', (error) => problems.push(`Page error: ${error.message}`));
page.on('request', (request) => {
  const { protocol, host } = new URL(request.url());
  if (protocol.startsWith('http') && !allowed.has(host)) problems.push(`Unexpected site: ${host}`);
});
page.on('response', (response) => {
  if (response.status() >= 400 && new URL(response.url()).host === new URL(url).host) problems.push(`${response.status()} ${response.url()}`);
});
await page.goto(url);
await page.getByText('Sample data', { exact: false }).first().waitFor({ timeout: 60_000 });
for (const name of ['Species', 'Work', 'Weather', 'Next work']) {
  await page.getByRole('tab', { name, exact: true }).click();
  await page.getByRole('tabpanel').filter({ hasNotText: /^Loading$/ }).first().waitFor();
  if (name === 'Weather') await page.getByText('Simulated weather', { exact: false }).first().waitFor();
}
await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some((canvas) => canvas.width > 300));
await page.waitForTimeout(3000);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
await browser.close();
assert.deepEqual([...new Set(problems)], []);
console.log('ok: the page opens with every tab, and nothing is blocked');
