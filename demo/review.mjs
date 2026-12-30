// Local operator only. Keep the input outside the repository and do not redirect the output to CI.
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import assert from 'node:assert/strict';
const privateFile = resolve(process.argv[2] || '.');
assert(!privateFile.startsWith(resolve('.') + sep) && !process.env.CI, 'Review outside CI with an external file');
function json(path) {
  try { return JSON.parse(readFileSync(path,'utf8')); }
  catch { throw Error('Cannot read review input'); }
}
const source = json(privateFile);
const demo = json('dist/data/records.json');
assert(source.sites.length && source.logs.length && source.orders.length);
const ids = new Set([...source.sites.map(s => s.site_id), ...source.orders.map(o => o.order_id)]);
const names = new Set(source.sites.flatMap(s => [s.client_id, s.site_name]).filter(Boolean));
const points = source.sites.filter(s => Number.isFinite(s.latitude) && Number.isFinite(s.longitude));
assert(points.length, 'No locations available for comparison');
function check(x,y) {
  assert(Number.isFinite(x) && Number.isFinite(y));
  assert(!points.some(p => Math.hypot((p.longitude-x)*87000,(p.latitude-y)*111000) < 100),
    'A synthetic location is too close to a private site. Regenerate before publishing.');
}
for (const s of demo.sites) {
  assert(!ids.has(s.site_id) && !names.has(s.site_name) && !names.has(s.client_id), 'Site collision');
  check(s.longitude,s.latitude);
}
for (const o of demo.orders) assert(!ids.has(o.order_id),'Order collision');
for (const kind of ['work-orders','work-logs','next-work']) {
  for (const f of json('dist/data/'+kind+'.geojson').features) {
    if (f.geometry) check(...f.geometry.coordinates);
  }
}
const median = list => list.sort((a,b) => a-b)[Math.floor(list.length/2)];
const share = (n,total) => 10*Math.round(10*n/total);
// Broad, rounded patterns. A group with few sites or logs is left out.
function profile(data) {
  const byOrder = new Map(data.orders.map(o => [o.order_id,o.site_id]));
  const quarters = {}, activities = {}, days = new Map(), crew = [];
  for (const log of data.logs) {
    const site = byOrder.get(log.order_id);
    if (!site || !Number.isFinite(log.hours)) continue;
    for (const [groups,key] of [[quarters,'Q'+Math.ceil(Number(log.worked_on.slice(5,7))/3)],[activities,log.activity]]) {
      const group = groups[key] ??= {sites:new Set(),logs:0};
      group.sites.add(site); group.logs++;
    }
    crew.push(log.hours);
    if (!days.has(site)) days.set(site,new Set());
    days.get(site).add(log.worked_on);
  }
  const large = Object.values(activities).filter(g => g.sites.size >= 10 && g.logs >= 100);
  const gaps = [];
  for (const dates of days.values()) {
    const sorted = [...dates].sort().map(d => Date.parse(d)/864e5);
    // Days in a row belong to one visit.
    for (let i=1;i<sorted.length;i++) if (sorted[i]-sorted[i-1] > 7) gaps.push(sorted[i]-sorted[i-1]);
  }
  const result = {'crew hours in a log':4*Math.round(median(crew)/4), 'days between visits':15*Math.round(median(gaps)/15),
    'share of the most common activity':share(Math.max(...large.map(g => g.logs)),crew.length)};
  for (const q of ['Q1','Q2','Q3','Q4']) {
    if (quarters[q]?.sites.size >= 10 && quarters[q].logs >= 100) result['share of '+q] = share(quarters[q].logs,crew.length);
  }
  return result;
}
const allowed = key => key.startsWith('share') ? 20 : key.startsWith('crew') ? 12 : 45;
const real = profile(source), made = profile(demo);
console.log('No identifier, name or location collision.');
for (const key of Object.keys(real)) {
  console.log((Math.abs(real[key]-made[key]) <= allowed(key) ? 'similar  ' : 'DIFFERENT') + ' ' + key);
}
if (process.argv.includes('--values')) {
  console.log('Local comparison only. Do not publish these values.');
  console.table({private:real, demo:made});
}
