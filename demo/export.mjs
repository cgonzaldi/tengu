// Run only in the disposable sample stack created by build.sh.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

const out = 'dist';
const read = p => readFileSync(p, 'utf8');
const save = (p, value) => writeFileSync(join(out, p), typeof value === 'string' ? value : JSON.stringify(value));
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const gateway = 'http://127.0.0.1:18502';
async function rpc(name) {
  const r = await fetch(gateway + '/api/rpc/' + name, {redirect:'error', signal:AbortSignal.timeout(60000)});
  assert(r.ok, 'Snapshot failed for ' + name.split('?')[0] + ' (' + r.status + ')');
  // Never ship optional free text from an operational table.
  return JSON.parse(await r.text(), (key, value) =>
    /^(notes?|description|comments?|attachments?|contact|email|phone|staff|employees?)$/i.test(key)
      ? undefined : value);
}
assert.equal(process.env.TENGU_MODE, 'static');
assert.equal(process.env.TENGU_DATA, 'sample');
const records = await rpc('records');
assert.equal(records.label, 'Sample data');
assert.equal(records.sites.length, 150);
const clients = new Set(records.sites.map(s => s.client_id));
assert.equal(clients.size, 8);
const sites = {};
for (const s of records.sites) {
  assert(/^S\d{4}$/.test(s.site_id) && /^Demo client 0[1-8]$/.test(s.client_id));
  assert(/^(Wattleglass|Copperfern|Paperwing|Silverreed|Moss Lantern) [A-Za-z ]+ \d{3}$/.test(s.site_name));
  assert(Number.isFinite(s.longitude) && Number.isFinite(s.latitude));
  sites[s.site_id] = '/data/sites/' + s.site_id + '.json';
}
assert.equal(Object.keys(sites).length, 150);
const orders = new Set(records.orders.map(o => o.order_id));
assert(orders.size >= 4000 && records.logs.length > 0);
assert(records.orders.every(o => /^W\d{4,}$/.test(o.order_id) && Object.hasOwn(sites, o.site_id)));
assert(records.logs.every(l => orders.has(l.order_id)));
const files = { records:'/data/records.json', next_work:'/data/next-work.json', weather:'/data/weather.json' };
const project = JSON.parse(read('project/tengu.geolibre.json'));
for (const layer of project.layers) {
  const name = layer.source.url.split('/').pop();
  assert(/^(councils|sightings|work_orders|work_logs|next_work)_geojson$/.test(name));
  layer.source.url = files[name] = '/data/' + name.replace('_geojson','').replaceAll('_','-') + '.geojson';
}
assert.equal(Object.keys(files).length, 8);
const date = new Intl.DateTimeFormat('sv-SE',{ timeZone:'Australia/Melbourne' }).format(new Date());
const manifest = { version:'0.3.0', date, dataset:'synthetic-v1', files, sites,
  sources:JSON.parse(read('data/public/manifest.json')), checksums:{}, counts:{
    sites:records.sites.length, clients:clients.size, orders:orders.size, logs:records.logs.length
  } };
mkdirSync('dist/data/sites', {recursive:true});
for (const [name, url] of Object.entries(files)) {
  const value = name === 'records' ? records : await rpc(name);
  if (name.endsWith('_geojson')) {
    assert.equal(value.type,'FeatureCollection');
    assert(value.features.length);
    manifest.counts[name] = value.features.length;
  }
  if (name === 'weather') {
    assert(value.days.length);
    value.credit = {text:'Simulated weather', saved_at:date};
  }
  if (name === 'next_work') {
    assert(value.items.length && value.accuracy.length);
    value.weather = {text:'Simulated weather', saved_at:date};
  }
  save(url.slice(1), value);
}
for (const [id,url] of Object.entries(sites)) {
  const detail = await rpc('site_detail?p_site=' + encodeURIComponent(id));
  assert(detail?.site?.site_id === id, 'Missing fictional site detail');
  save(url.slice(1), detail);
}
mkdirSync('dist/project',{recursive:true});
save('project/tengu.geolibre.json',project);
for (const asset of ['boot.js','theme.css','plugin']) {
  cpSync('web/' + asset,'dist/tengu/' + asset,{recursive:true});
}
cpSync('web/sw.js','dist/sw.js');
save('tengu/demo.js','globalThis.TENGU_DEMO = ' + JSON.stringify({date,files,sites}) + ';\n');
const html = await (await fetch(gateway + '/')).text();
assert(html.includes('/tengu/boot.js') && html.includes('/tengu/theme.css'));
save('index.html',html.replace('<script src="/tengu/boot.js">','<script src="/tengu/demo.js"></script><script src="/tengu/boot.js">'));
assert(read('dist/index.html').includes('/tengu/demo.js'));
// The plugin list would come from another site. The demo offers no plugins, so it reads an empty list.
const deployment = existsSync('dist/deployment.json') ? JSON.parse(read('dist/deployment.json')) : {version:1};
save('deployment.json',{...deployment, plugins:{...deployment.plugins, registryUrl:'/plugins/registry.json'}});
mkdirSync('dist/plugins',{recursive:true});
save('plugins/registry.json',{version:1, plugins:[]});
save('plugins/blocklist.json',{version:1, blocked:[]});
save('404.html','<h1>Page unavailable</h1><a href="/">Open Tengu</a>');
save('credits.txt','Tengu demo | Sample data only. Weather is simulated. No operational advice.\n' +
  'OpenFreeMap | OpenMapTiles | OpenStreetMap contributors https://www.openstreetmap.org/copyright\n\n' +
  read('LICENSE') + '\n' + read('docs/SOURCES.md') + '\n' + read('dist/geolibre-licence.txt'));
save('_headers','/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Cache-Control: no-cache\n/assets/*\n  ! Cache-Control\n  Cache-Control: public, max-age=86400\n/data/*.geojson\n  Content-Type: application/geo+json\n');
const forbidden = /(?:\b(?:postgres(?:ql)?|file):\/\/|https?:\/\/(?:localhost|127\.0\.0\.1)|BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[a-z0-9._-]{20,}|[\w.+-]+@[\w-]+\.[a-z]{2,}|\/api\/rpc\/)/i;
const entries = readdirSync(out,{recursive:true});
assert(entries.length < 20000);
for (const entry of entries) {
  const path = entry.replaceAll('\\','/');
  const file = join(out,path);
  const stat = lstatSync(file);
  assert(!stat.isSymbolicLink() && !/(^|\/)(\.env|\.git|_worker\.js)|\.(pem|key|map)$/i.test(path));
  if (stat.isDirectory()) continue;
  assert(stat.size <= 25*1024*1024, 'Oversized Pages asset: ' + path);
  if (/^(data\/|project\/|index\.html|deployment\.json|geolibre-runtime-config\.js|tengu\/)/.test(path)) {
    // The panel's own code keeps its server mode, so only its path to the API is allowed there.
    const text = path === 'tengu/plugin/index.js' ? read(file).replace('/api/rpc/','') : read(file);
    assert(!forbidden.test(text), 'Unexpected private or live reference in ' + path);
    manifest.checksums[path] = sha(file);
  }
}
save('data/manifest.json',manifest);
console.log('Demo export', manifest.counts);
