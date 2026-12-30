import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const base = process.env.DEMO_URL ?? 'http://127.0.0.1:8788/';
const allowed = new Set([new URL(base).host, 'tiles.openfreemap.org']);
const json = async path => (await fetch(new URL(path,base))).json();
const manifest = await json('/data/manifest.json');
const records = await json('/data/records.json');
assert.equal(records.orders.length, manifest.counts.orders);
assert.equal(records.logs.length, manifest.counts.logs);

const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
try {
  for (const [width,height] of [[1440,900],[1024,768],[390,844]]) {
    const page = await browser.newPage({viewport:{width,height}});
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) errors.push(response.status()+' '+response.url()); });
    page.on('request', request => {
      const url = new URL(request.url());
      if (/^https?:$/.test(url.protocol) && !allowed.has(url.host)) errors.push('Other site: '+url.href);
      if (url.pathname.startsWith('/api/')) errors.push(url.href);
    });
    await page.goto(base, {waitUntil:'domcontentloaded'});
    const label = page.locator('.tengu .data-label').filter({hasText:'Sample data · '+manifest.date});
    await label.waitFor();
    await page.locator('canvas').first().waitFor({state:'attached'});
    for (const tab of ['species','work','weather','next']) {
      const button = page.locator('#tengu-tab-'+tab);
      await button.click();
      assert.equal(await button.getAttribute('aria-selected'),'true');
      if (tab === 'work') {
        const bar = page.locator('.tengu [data-chart="By month"] button').first();
        await bar.click();
        await page.locator('.tengu .chip').first().click();
      }
      assert.equal(await page.locator('.tengu [role=alert]').count(),0);
    }
    // The three guided scenarios
    for (const [title,tab] of [['Explore weed distribution','species'],['Compare field hours','work'],['Plan upcoming visits','next']]) {
      await page.locator('.demo-guide summary').click();
      await page.getByRole('button',{name:title}).click();
      assert.equal(await page.locator('#tengu-tab-'+tab).getAttribute('aria-selected'),'true');
    }
    await page.locator('.tengu [data-site]').first().click();
    await page.locator('.tengu .site').first().waitFor();
    if (process.env.SHOTS) await page.screenshot({path:`${process.env.SHOTS}/demo-${width}.png`});
    await page.reload({waitUntil:'domcontentloaded'});
    await label.waitFor();
    assert.deepEqual(errors,[]);
    console.log('Passed', width, height);
    await page.close();
  }
} finally { await browser.close(); }
