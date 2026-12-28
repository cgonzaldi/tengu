import { connectMap } from './map.js';

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 });
const monthName = (key, style = 'long') => new Date(`${key}-01T00:00:00`).toLocaleDateString('en-AU', { month: style, year: 'numeric' });

const map = connectMap($('map'));
const picked = { client: '', site_id: '', activity: '', month: '' };
const SELECTS = { client: 'client', site: 'site_id', activity: 'activity' };
let logs = [];
let siteNames = new Map();

// Every log that passes the filters. A chart leaves its own filter out, so its other bars stay available.
function matching(except) {
  const tests = Object.entries(picked).filter(([field, value]) => value && field !== except);
  return logs.filter((log) => tests.every(([field, value]) => log[field] === value));
}

function hoursBy(field) {
  const rows = new Map();
  for (const log of matching(field)) {
    const row = rows.get(log[field]) ?? { key: log[field], hours: 0, logs: 0 };
    row.hours += log.hours;
    row.logs += 1;
    rows.set(log[field], row);
  }
  return [...rows.values()].sort((a, b) => b.hours - a.hours || a.key.localeCompare(b.key));
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function pick(field, value) {
  picked[field] = picked[field] === value ? '' : value;
  // A site belongs to one client, so a new client may rule out the chosen site.
  if (field === 'client' && picked.client && !logs.some((log) => log.site_id === picked.site_id && log.client === picked.client)) picked.site_id = '';
  refresh();
}

// One bar: a button as tall or as wide as its track, so thin bars are still easy to hit.
function bar(field, row, name, size, share) {
  const node = element('button', undefined, 'slot');
  const text = `${name}: ${number.format(row.hours)} hours, ${number.format(row.logs)} ${row.logs === 1 ? 'log' : 'logs'}`;
  node.type = 'button';
  node.dataset.key = row.key;
  node.setAttribute('aria-label', text);
  node.setAttribute('aria-pressed', String(picked[field] === row.key));
  if (picked[field] && picked[field] !== row.key) node.classList.add('dim');
  const mark = element('span', undefined, 'mark');
  mark.style[size] = `${share}%`;
  node.append(mark);
  const show = () => {
    const box = node.getBoundingClientRect();
    $('tip').textContent = text;
    $('tip').hidden = false;
    $('tip').style.left = `${Math.max(8, Math.min(box.left, innerWidth - $('tip').offsetWidth - 8))}px`;
    $('tip').style.top = `${box.top - 34}px`;
  };
  const hide = () => { $('tip').hidden = true; };
  node.addEventListener('pointerenter', show);
  node.addEventListener('focus', show);
  node.addEventListener('pointerleave', hide);
  node.addEventListener('blur', hide);
  node.addEventListener('click', () => { hide(); pick(field, row.key); });
  return node;
}

function empty(id) {
  if (!$(id).childElementCount) $(id).append(element('p', 'No work logs match these filters.', 'empty'));
}

function drawSites() {
  const rows = hoursBy('site_id');
  const top = rows[0]?.hours ?? 1;
  $('by-site').replaceChildren(...rows.map((row, index) => {
    const node = bar('site_id', row, siteNames.get(row.key), 'height', (row.hours / top) * 85);
    if (index === 0) node.append(element('b', number.format(row.hours)));
    return node;
  }));
  empty('by-site');
  const chosen = rows.find((row) => row.key === picked.site_id);
  const total = rows.reduce((sum, row) => sum + row.hours, 0);
  let half = 0;
  let running = 0;
  while (running < total / 2) running += rows[half++].hours;
  if (chosen) $('sites-finding').textContent = `${siteNames.get(chosen.key)}: ${number.format(chosen.hours)} hours, number ${rows.indexOf(chosen) + 1} of ${rows.length} sites.`;
  else if (rows.length > 1) $('sites-finding').textContent = `${half} of ${rows.length} sites took half of the hours. Highest: ${siteNames.get(rows[0].key)}, ${number.format(rows[0].hours)} hours.`;
  else $('sites-finding').textContent = rows.length ? `${siteNames.get(rows[0].key)}: ${number.format(rows[0].hours)} hours.` : '';
}

function drawMonths(allMonths) {
  const known = new Map(hoursBy('month').map((row) => [row.key, row]));
  const top = Math.max(...[...known.values()].map((row) => row.hours), 1);
  // Months without work stay in the chart, so it keeps true spacing in time.
  $('by-month').replaceChildren(...allMonths.map((key, index) => {
    const row = known.get(key) ?? { key, hours: 0, logs: 0 };
    const node = bar('month', row, monthName(key), 'height', (row.hours / top) * 85);
    if (row.hours === top) node.append(element('b', number.format(row.hours)));
    if (index === 0 || key.endsWith('-01')) node.append(element('small', key.slice(0, 4)));
    return node;
  }));
}

function drawWorks(names) {
  const rows = hoursBy('activity');
  const top = rows[0]?.hours ?? 1;
  $('by-activity').replaceChildren(...rows.flatMap((row) => {
    const node = bar('activity', row, names.get(row.key), 'width', (row.hours / top) * 80);
    node.append(element('span', number.format(row.hours)));
    return [element('span', names.get(row.key)), node];
  }));
  empty('by-activity');
}

let months = [];
let works = new Map();

function refresh() {
  const rows = matching();
  $('total-logs').textContent = number.format(rows.length);
  $('total-hours').textContent = number.format(rows.reduce((sum, log) => sum + log.hours, 0));
  $('total-sites').textContent = number.format(new Set(rows.map((log) => log.site_id)).size);
  const last = rows.reduce((latest, log) => (log.month > latest ? log.month : latest), '');
  $('last-work').textContent = last ? monthName(last, 'short') : '–';
  // The site list follows the client.
  const names = [...new Map(logs.filter((log) => !picked.client || log.client === picked.client).map((log) => [log.site_id, log.site_name]))];
  $('site').replaceChildren(new Option('All sites', ''), ...names.sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => new Option(name, id)));
  for (const [id, field] of Object.entries(SELECTS)) $(id).value = picked[field];
  $('clear').disabled = !Object.values(picked).some(Boolean);
  drawSites();
  drawMonths(months);
  drawWorks(works);
  map.show({ ...picked }, rows).catch(fail);
}

function fail(error) {
  console.error(error);
  $('problem').textContent = 'Tengu could not load this view. Check that all services are running, then reload the page.';
  $('problem').hidden = false;
}

async function start() {
  for (const layer of ['logs', 'orders', 'sightings', 'councils']) {
    $(`show-${layer}`).addEventListener('change', (event) => map.toggle(layer, event.target.checked));
  }
  for (const [id, field] of Object.entries(SELECTS)) {
    $(id).addEventListener('change', (event) => { picked[field] = ''; pick(field, event.target.value); });
  }
  $('filters').addEventListener('submit', (event) => event.preventDefault());
  $('clear').addEventListener('click', () => { for (const field of Object.keys(picked)) picked[field] = ''; refresh(); });

  const response = await fetch('/api/rpc/work_logs_geojson');
  if (!response.ok) throw new Error(`work_logs_geojson: ${response.status}`);
  logs = (await response.json()).features.map(({ properties, geometry }) => ({ ...properties, point: geometry.coordinates }));
  siteNames = new Map(logs.map((log) => [log.site_id, log.site_name]));
  works = new Map(logs.map((log) => [log.activity, log.activity_name]));
  const seen = logs.map((log) => log.month).sort();
  for (let key = seen[0]; key && key <= seen.at(-1);) {
    months.push(key);
    const [year, month] = key.split('-').map(Number);
    key = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
  }
  $('client').append(...[...new Set(logs.map((log) => log.client))].sort().map((name) => new Option(name)));
  $('activity').append(...[...works].sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) => new Option(name, key)));
  refresh();
}

start().catch(fail);
