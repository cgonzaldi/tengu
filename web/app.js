import { connectMap } from './map.js';

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('en-AU');
const signed = new Intl.NumberFormat('en-AU', { signDisplay: 'exceptZero', minimumFractionDigits: 1 });
const STATUS = { planned: 'Planned', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };
const ACTIVITY = {
  chemical_spray: 'Chemical spray', brushcutting: 'Brushcutting', hand_weeding: 'Hand weeding', cut_and_paint: 'Cut and paint',
  planting: 'Planting', litter_removal: 'Litter removal', watering: 'Watering',
};
const RAMP = ['#E8EEDD', '#C3D4AE', '#93B37F', '#5E8F5A', '#2F5D46'];
// Two hues with a neutral middle: more work than sightings, balanced, more sightings than work.
const GAP_SCALE = [[-100, '#7A5A43', 'More work'], [-3, '#C2AD9C', ''], [-1, '#E2DDD2', 'Balanced'], [1, '#8FB0B8', ''], [3, '#346B7A', 'More sightings']];

const map = connectMap($('map'));
let latest = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function filters() {
  const year = $('period').value;
  const query = new URLSearchParams();
  if (year) { query.set('p_from', `${year}-01-01`); query.set('p_to', `${year}-12-31`); }
  if ($('species').value) query.set('p_species', $('species').value);
  if ($('council').value) query.set('p_council', $('council').value);
  return query;
}

async function read(name, query) {
  const response = await fetch(`/api/rpc/${name}?${query}`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json();
}

function slot(label, value, unit = 'orders') {
  const node = element('div', undefined, 'slot');
  const text = `${number.format(value)} ${unit}, ${label}`;
  node.tabIndex = 0;
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', text);
  const show = () => {
    const box = node.getBoundingClientRect();
    $('tip').textContent = text;
    $('tip').hidden = false;
    $('tip').style.left = `${Math.min(box.left, innerWidth - $('tip').offsetWidth - 8)}px`;
    $('tip').style.top = `${box.top - 34}px`;
  };
  const hide = () => { $('tip').hidden = true; };
  node.addEventListener('pointerenter', show);
  node.addEventListener('focus', show);
  node.addEventListener('pointerleave', hide);
  node.addEventListener('blur', hide);
  return node;
}

// The API lists only months with data. Fill the rest, so the chart keeps true spacing in time.
function monthsWithOrders(rows) {
  const known = new Map(rows.filter((row) => row.orders > 0).map((row) => [row.month, row]));
  if (!known.size) return [];
  const [first, last] = [[...known.keys()].at(0), [...known.keys()].at(-1)];
  const months = [];
  let [year, month] = first.split('-').map(Number);
  for (let key = first; key <= last;) {
    months.push(known.get(key) ?? { month: key, orders: 0 });
    month += 1;
    if (month > 12) { month = 1; year += 1; }
    key = `${year}-${String(month).padStart(2, '0')}`;
  }
  return months;
}

function drawMonths(rows) {
  const months = monthsWithOrders(rows);
  const top = Math.max(...months.map((row) => row.orders), 0);
  const highest = months.find((row) => row.orders === top);
  $('by-month').replaceChildren(...months.map((row, index) => {
    const date = new Date(`${row.month}-01T00:00:00`);
    const node = slot(date.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' }), row.orders);
    const mark = element('div', undefined, 'mark');
    mark.style.height = `${(row.orders / top) * 85}%`;
    node.append(mark);
    if (row === highest) {
      const value = element('b', number.format(row.orders));
      value.style.bottom = '87%';
      node.append(value);
    }
    if (index === 0 || row.month.endsWith('-01')) node.append(element('small', row.month.slice(0, 4)));
    return node;
  }));
  if (!months.length) $('by-month').append(element('p', 'No orders match these filters.', 'empty'));
}

function drawStatuses(rows) {
  const top = Math.max(...rows.map((row) => row.orders), 1);
  $('by-status').replaceChildren(...Object.keys(STATUS).flatMap((key) => {
    const { orders } = rows.find((row) => row.status === key);
    const node = slot(STATUS[key].toLowerCase(), orders);
    const mark = element('div', undefined, 'mark');
    mark.style.width = `${(orders / top) * 80}%`;
    node.append(mark, element('span', number.format(orders)));
    return [element('span', STATUS[key]), node];
  }));
}

function drawActivities({ logs, hours, by_activity: rows }) {
  $('log-total').textContent = logs ? `${number.format(logs)} work logs, ${number.format(hours)} hours.` : 'No work logs match these filters.';
  const top = Math.max(...rows.map((row) => row.hours), 1);
  $('by-activity').replaceChildren(...rows.flatMap((row) => {
    const name = ACTIVITY[row.activity];
    const node = slot(`${name.toLowerCase()}, ${number.format(row.logs)} logs`, row.hours, 'hours');
    const mark = element('div', undefined, 'mark');
    mark.style.width = `${(row.hours / top) * 75}%`;
    node.append(mark, element('span', number.format(row.hours)));
    return [element('span', name), node];
  }));
}

function drawGap(councils) {
  const ranked = councils.filter((row) => row.gap !== null && row.sightings + row.orders > 0).sort((a, b) => b.gap - a.gap);
  $('gap-rows').replaceChildren(...ranked.slice(0, 5).map((row) => {
    const line = element('tr');
    line.append(element('td', row.lga_name), element('td', number.format(row.sightings)),
      element('td', number.format(row.orders)), element('td', signed.format(row.gap)));
    return line;
  }));
  if (!ranked.length) $('gap-highlight').textContent = 'There is not enough data to compare for these filters.';
  else if (ranked.length === 1) $('gap-highlight').textContent = `Illustrative gap for ${ranked[0].lga_name}: ${signed.format(ranked[0].gap)} points.`;
  else $('gap-highlight').textContent = `Highest illustrative gap: ${ranked[0].lga_name}, ${signed.format(ranked[0].gap)} points.`;
}

function scaleFor(field, councils) {
  if (field === 'gap') return GAP_SCALE.map(([value, color, label]) => ({ value, color, label }));
  const top = Math.max(...councils.map((row) => row[field]), 0);
  const round = top > 25 ? 5 : 1;
  const step = Math.max(1, Math.ceil(top / RAMP.length / round) * round);
  return RAMP.map((color, index) => ({
    value: index * step,
    color,
    label: index === RAMP.length - 1 ? `${number.format(index * step)} or more` : step === 1 ? `${index}` : `${number.format(index * step)}–${number.format((index + 1) * step - 1)}`,
  }));
}

function drawScale(scale) {
  $('scale').replaceChildren(...scale.map(({ color, label }) => {
    const line = element('li');
    const swatch = element('i');
    swatch.style.background = color;
    line.append(swatch, label || '\u00a0');
    return line;
  }));
}

async function refresh() {
  const turn = ++latest;
  const query = filters();
  const field = $('shade').value;
  document.body.classList.add('loading');
  try {
    const [summary, councils] = await Promise.all([read('summary', query), read('councils_geojson', query)]);
    if (turn !== latest) return;
    for (const node of document.querySelectorAll('[data-total]')) {
      node.textContent = number.format(summary.totals[node.dataset.total]);
    }
    drawMonths(summary.by_month);
    drawStatuses(summary.by_status);
    drawActivities(summary.work_logs);
    drawGap(summary.by_council);
    const scale = scaleFor(field, summary.by_council);
    drawScale(scale);
    $('problem').hidden = true;
    await map.show({
      key: `${field}?${query}`, councils, field, scale,
      from: query.get('p_from'), to: query.get('p_to'),
      species: $('species').value, speciesName: $('species').selectedOptions[0].textContent,
      council: $('council').value, activity: $('activity').value, isCurrent: () => turn === latest,
    });
  } catch (error) {
    if (turn !== latest) return;
    console.error(error);
    $('problem').textContent = 'Tengu could not load this view. Check that all services are running, then reload the page.';
    $('problem').hidden = false;
  } finally {
    if (turn === latest) document.body.classList.remove('loading');
  }
}

async function start() {
  try {
    const summary = await read('summary', '');
    const add = (id, rows, value, label) => $(id).append(...rows
      .map((row) => new Option(row[label], row[value]))
      .sort((a, b) => a.text.localeCompare(b.text)));
    add('species', summary.by_species, 'species_code', 'common_name');
    add('council', summary.by_council, 'lga_code', 'lga_name');
  } catch (error) {
    console.error(error);
  }
  $('activity').append(...Object.entries(ACTIVITY).map(([value, label]) => new Option(label, value)));
  for (const id of ['period', 'species', 'council', 'activity', 'shade']) $(id).addEventListener('change', refresh);
  for (const layer of ['sightings', 'orders', 'logs', 'councils']) {
    $(`show-${layer}`).addEventListener('change', (event) => map.toggle(layer, event.target.checked));
  }
  $('filters').addEventListener('submit', (event) => event.preventDefault());
  await refresh();
}

start();
