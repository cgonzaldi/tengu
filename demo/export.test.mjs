import assert from 'node:assert/strict';
import { cpSync, readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const base = process.cwd();
const original = globalThis.fetch;
const sites = Array.from({length:150}, (_,i) => ({
  site_id:'S'+String(i+1).padStart(4,'0'), client_id:'Demo client 0'+(i%8+1),
  site_name:'Silverreed Wetland 001', latitude:-38, longitude:145
}));
const orders = Array.from({length:4000}, (_,i) => ({order_id:'W'+(1000+i),site_id:sites[i%150].site_id}));
const records = { label:'Sample data',sites,orders,logs:[{order_id:'W1000'}] };
const responses = {
  records, next_work:{items:[{}],accuracy:[{}]}, weather:{days:[{}]},
  site_detail:{site:sites[0]}
};
process.env.TENGU_DATA = 'sample';
process.env.TENGU_MODE = 'static';
async function build(label, key) {
  const folder = mkdtempSync(join(tmpdir(),'tengu-test-'));
  for (const file of ['project','web','LICENSE','docs/SOURCES.md','data/public/manifest.json']) {
    cpSync(join(base,file),join(folder,file),{recursive:true});
  }
  cpSync(join(base,'demo/geolibre-licence.txt'),join(folder,'dist/geolibre-licence.txt'));
  globalThis.fetch = async url => {
    const path = new URL(url);
    if (path.pathname === '/') return new Response('<link href="/tengu/theme.css"><script src="/tengu/boot.js"></script>');
    const name = path.pathname.split('/').pop();
    if (name === 'records') return Response.json({...records,label, note:'Should be removed'});
    if (name === 'site_detail') return Response.json({site:sites.find(s => s.site_id === path.searchParams.get('p_site'))});
    return Response.json(responses[name] || {type:'FeatureCollection',features:[{}]});
  };
  process.chdir(folder);
  try { await import('./export.mjs?' + key); }
  finally { process.chdir(base); globalThis.fetch = original; }
  return folder;
}
test('refuse a company snapshot', async () => {
  await assert.rejects(build('Company data','company'), /Sample data/);
});
test('export all tabs, map layers and site lookups', async () => {
  const dir = join(await build('Sample data','sample'),'dist');
  const read = path => readFileSync(join(dir,path),'utf8');
  const manifest = JSON.parse(read('data/manifest.json'));
  assert.equal(Object.keys(manifest.sites).length,150);
  assert(!read('data/records.json').includes('Should be removed'));
  for (const url of [...Object.values(manifest.files), ...Object.values(manifest.sites)]) {
    assert(existsSync(join(dir,url)));
    assert(manifest.checksums[url.slice(1)]);
  }
  assert.equal(JSON.parse(read(manifest.sites.S0075)).site.site_id,'S0075');
  assert(!read('project/tengu.geolibre.json').includes('/api/'));
  assert(read('index.html').indexOf('/tengu/demo.js') < read('index.html').indexOf('/tengu/boot.js'));
});

test('same panel requests server RPCs or local snapshot files', async () => {
  const panel = readFileSync(join(base,'web/plugin/index.js'),'utf8');
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(panel + '\nexport {get};').toString('base64');
  globalThis.fetch = async url => Response.json({url});
  try {
    const server = await import(moduleUrl + '#server');
    assert.equal((await server.get('site_detail',{p_site:'A & B'})).url, '/api/rpc/site_detail?p_site=A+%26+B');
    globalThis.TENGU_DEMO = {files:{records:'/data/records.json'},sites:{S0001:'/data/sites/S0001.json'}};
    const demo = await import(moduleUrl + '#demo');
    assert.equal((await demo.get('records')).url, '/data/records.json');
    assert.equal((await demo.get('site_detail',{p_site:'S0001'})).url, '/data/sites/S0001.json');
    await assert.rejects(demo.get('site_detail',{p_site:'../unknown'}),/Missing snapshot/);
    await assert.rejects(demo.get('unavailable'),/Missing snapshot/);
  } finally {
    delete globalThis.TENGU_DEMO;
    globalThis.fetch = original;
  }
});
