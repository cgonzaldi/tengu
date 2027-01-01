// The Tengu panel inside GeoLibre: next work, species, work and weather. One file, because GeoLibre loads a plugin as one file.
const ID = 'tengu';
const TABS = { next: 'Next work', species: 'Species', work: 'Work', weather: 'Weather' };
// The map layer that belongs to each tab. Opening a tab shows its layer and hides the others.
const TAB_LAYER = { next: 'next', species: 'sightings', work: 'logs', weather: 'next' };
const LAYERS = {
  next: { name: 'Next work', url: 'next_work_geojson' },
  logs: { name: 'Work logs', url: 'work_logs_geojson' },
  orders: { name: 'Work orders', url: 'work_orders_geojson' },
  sightings: { name: 'Weed sightings', url: 'sightings_geojson' },
};
const STATES = {
  overdue: ['Overdue', 'due'], due_now: ['Due now', 'due'], check_records: ['Check the records', 'check'],
  coming: ['Coming', 'coming'], may_have_ended: ['May have ended', 'ended'],
};
const FIRST_ROWS = 15;

// ---------------------------------------------------------------- words, numbers and dates
const whole = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 });
const tenth = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 });
const amount = (value) => (value !== 0 && Math.abs(value) < 10 ? tenth : whole).format(value);
const count = (n, one, many = `${one}s`) => `${whole.format(n)} ${n === 1 ? one : many}`;
const words = (code) => code[0].toUpperCase() + code.slice(1).replaceAll('_', ' ');
const localDate = (iso) => new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00`);
const date = (iso, options = { day: 'numeric', month: 'short', year: 'numeric' }) => localDate(iso).toLocaleDateString('en-AU', options);
const month = (key) => date(key, { month: 'long', year: 'numeric' });
const addDays = (iso, days) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const mean = (rows, value) => rows.reduce((sum, row) => sum + value(row), 0) / rows.length;

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const demo = globalThis.TENGU_DEMO;
async function get(name, params = {}) {
  const query = new URLSearchParams(params);
  const url = demo
    ? (name === 'site_detail' ? demo.sites[params.p_site] : demo.files[name])
    : `/api/rpc/${name}${query.size ? `?${query}` : ''}`;
  if (!url) throw new Error('Missing snapshot entry for ' + name);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.json();
}

// ---------------------------------------------------------------- the panel
function createPanel(app, root) {
  const picked = { client: '', site: '', work: '', month: '', species: '' };
  const open = new Set();
  const scrolled = new Map();
  let tab = 'next';
  let measure = 'hours';
  let weatherCouncil = '';
  let data;
  let closed = false;

  const view = {
    label: h('strong', { class: 'data-label' }),
    filters: h('div', { class: 'filters', role: 'group', 'aria-label': 'Filters' }),
    chips: h('div', { class: 'chips' }),
    tabs: h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Tengu' }),
    body: h('div', { class: 'body', role: 'tabpanel', id: 'tengu-tabpanel', tabindex: '-1' }, h('p', { class: 'quiet' }, 'Loading')),
    tip: h('div', { class: 'tip', role: 'presentation', hidden: true }),
  };
  root.replaceChildren(h('div', { class: 'tengu' }, view.label, view.filters, view.chips, view.tabs, view.body, view.tip));

  // ---------------------------------------------------------------- data
  async function load() {
    const [records, next, weather] = await Promise.all([get('records'), get('next_work'), get('weather')]);
    const sites = new Map(records.sites.map((site) => [site.site_id, site]));
    const orders = new Map(records.orders.map((order) => [order.order_id, { ...order, site: sites.get(order.site_id), activities: new Set() }]));
    const logs = records.logs.map((log) => {
      const order = orders.get(log.order_id);
      order.activities.add(log.activity);
      return { ...log, order, site: order.site, month: log.worked_on.slice(0, 7) };
    });
    const chemicals = records.chemicals.map((use) => ({ ...use, order: orders.get(use.order_id), site: orders.get(use.order_id).site }));
    data = { ...records, sites, orders: [...orders.values()], logs, chemicals, next, weather, months: monthsBetween(logs.map((log) => log.month)) };
    view.label.textContent = records.label;
    if (demo) {
      const guide = h('details', { class: 'demo-guide' },
        h('summary', {}, 'Explore the demo'),
        ...[['species', 'Explore weed distribution'], ['work', 'Compare field hours'], ['next', 'Plan upcoming visits']]
          .map(([key, title]) => h('button', { type: 'button', class: 'link', onclick: () => {
            guide.open = false;
            clear();
            openTab(key);
          } }, title)),
        h('a', { href: 'https://github.com/shinrinyoku-tech/tengu', target: '_blank', rel: 'noopener' }, 'GitHub'),
        h('a', { href: '/credits.txt', target: '_blank', rel: 'noopener' }, 'Data and licences'));
      view.label.replaceChildren('Sample data · ' + demo.date + ' · Simulated weather', guide);
    }
  }

  function monthsBetween(seen) {
    const sorted = [...seen].sort();
    const result = [];
    for (let key = sorted[0]; key && key <= sorted.at(-1);) {
      result.push(key);
      const [year, number] = key.split('-').map(Number);
      key = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
    }
    return result;
  }

  const siteFits = (site, except) => (except === 'client' || !picked.client || site.client_id === picked.client)
    && (except === 'site' || !picked.site || site.site_id === picked.site);
  const speciesFits = (order, except) => except === 'species' || !picked.species || order.species.includes(picked.species);
  // Every row that passes the filters. A chart leaves its own filter out, so its other bars stay available.
  const logsFor = (except) => data.logs.filter((log) => siteFits(log.site, except) && speciesFits(log.order, except)
    && (except === 'work' || !picked.work || log.activity === picked.work) && (except === 'month' || !picked.month || log.month === picked.month));
  const chemicalsFor = (except) => data.chemicals.filter((use) => siteFits(use.site, except) && speciesFits(use.order, except)
    && (except === 'work' || !picked.work || use.order.activities.has(picked.work)) && (except === 'month' || !picked.month || use.month === picked.month));
  // A visit is a work order with logged work.
  const visitsFor = (except) => data.orders.filter((order) => order.worked_on && siteFits(order.site, except) && speciesFits(order, except)
    && (except === 'work' || !picked.work || order.activities.has(picked.work)) && (except === 'month' || !picked.month || order.worked_on.startsWith(picked.month)));

  // ---------------------------------------------------------------- filters and the map
  function pick(field, value, { fromMap = false } = {}) {
    picked[field] = picked[field] === value ? '' : value;
    // A site belongs to one client, so a new client may rule out the chosen site.
    if (field === 'client' && picked.site && !siteFits(data.sites.get(picked.site))) picked.site = '';
    if (field === 'site' && picked.site) {
      weatherCouncil = data.sites.get(picked.site).lga_code ?? weatherCouncil;
      if (!fromMap) zoomTo(data.sites.get(picked.site));
    }
    draw();
    // A list or the map opens the site's own view, so start at its top. A chart stays where it is.
    if (field === 'site' && (fromMap || tab !== 'work')) view.body.scrollTop = 0;
    filterMap();
  }

  function clear() {
    for (const field of Object.keys(picked)) picked[field] = '';
    draw();
    filterMap();
  }

  function zoomTo({ longitude, latitude }) {
    if (longitude === null) return;
    app.fitBounds?.([longitude - 0.012, latitude - 0.009, longitude + 0.012, latitude + 0.009]);
  }

  const layerId = (key) => app.listLayers?.().find(({ id, name }) => id === key || name === LAYERS[key].name)?.id;
  const complete = {};
  const filtered = new Set();
  let run = 0;

  // The chosen site is not a map filter: the map moves there, and the other sites stay so another can be clicked.
  async function filterMap() {
    const mine = ++run;
    const name = picked.species && data.species[picked.species].name;
    const hasName = (list) => !name || (list ?? '').split(', ').includes(name);
    const fits = {
      next: (p) => (!picked.client || p.client_id === picked.client) && hasName(p.species) && (!picked.work || (p.techniques ?? '').split(', ').includes(picked.work)),
      logs: (p) => (!picked.client || p.client_id === picked.client) && hasName(p.species) && (!picked.work || p.activity === picked.work) && (!picked.month || p.month === picked.month),
      orders: (p) => (!picked.client || p.client_id === picked.client) && hasName(p.species) && (!picked.month || p.month === picked.month),
      sightings: (p) => !picked.species || p.species_code === picked.species,
    };
    const active = {
      next: picked.client || name || picked.work, logs: picked.client || name || picked.work || picked.month,
      orders: picked.client || name || picked.month, sightings: picked.species,
    };
    await Promise.all(Object.keys(LAYERS).filter((key) => active[key] || filtered.has(key)).map(async (key) => {
      complete[key] ??= get(LAYERS[key].url).catch((error) => { delete complete[key]; throw error; });
      const all = await complete[key];
      const id = layerId(key);
      if (closed || mine !== run || !id) return; // a newer choice replaced this one, or the user removed the layer
      app.updateGeoJsonLayer?.(id, active[key] ? { ...all, features: all.features.filter(({ properties }) => fits[key](properties)) } : all);
      if (active[key]) filtered.add(key); else filtered.delete(key);
    })).catch(fail);
  }

  function openTab(key) {
    tab = key;
    for (const other of new Set(Object.values(TAB_LAYER))) {
      const id = layerId(other);
      if (id) app.setLayerVisibility?.(id, other === TAB_LAYER[key]);
    }
    draw();
    view.body.scrollTop = 0;
  }

  // ---------------------------------------------------------------- small pieces
  const section = (title, ...children) => h('section', { 'aria-label': title }, h('h3', {}, title), ...children);
  const quiet = (...children) => h('p', { class: 'quiet' }, ...children);
  const mark = (state) => h('span', { class: `state ${STATES[state][1]}` }, STATES[state][0]);
  const toggle = (key) => { open.has(key) ? open.delete(key) : open.add(key); draw(); };
  const more = (key, total) => total > FIRST_ROWS && h('button', { type: 'button', class: 'link', 'data-f': `more-${key}`, onclick: () => toggle(key) },
    open.has(key) ? 'Show fewer' : `Show all ${whole.format(total)}`);
  const firstOf = (key, rows) => (open.has(key) ? rows : rows.slice(0, FIRST_ROWS));

  function fold(key, title, ...children) {
    const node = h('details', { open: open.has(key) }, h('summary', {}, title), ...children);
    node.addEventListener('toggle', () => { node.open ? open.add(key) : open.delete(key); });
    return node;
  }

  function table(caption, heads, rows) {
    return h('div', { class: 'scroll' }, h('table', { 'aria-label': caption },
      h('thead', {}, h('tr', {}, heads.map((head) => h('th', { scope: 'col' }, head)))),
      h('tbody', {}, rows.map((row) => h('tr', {}, row.map((cell, index) => (index ? h('td', {}, cell) : h('th', { scope: 'row' }, cell))))))));
  }

  function tile(label, value, note) {
    return h('div', { class: 'tile', role: 'group', 'aria-label': label }, h('span', {}, label), h('strong', {}, value), note && h('small', {}, note));
  }

  function hints(node, text) {
    const show = () => {
      const box = node.getBoundingClientRect();
      const frame = root.getBoundingClientRect();
      view.tip.textContent = text;
      view.tip.hidden = false;
      view.tip.style.left = `${Math.max(frame.left + 8, Math.min(box.left, frame.right - view.tip.offsetWidth - 8))}px`;
      view.tip.style.top = `${Math.max(4, box.top - view.tip.offsetHeight - 6)}px`;
    };
    const hide = () => { view.tip.hidden = true; };
    for (const [event, action] of [['pointerenter', show], ['focus', show], ['pointerleave', hide], ['blur', hide], ['click', hide]]) node.addEventListener(event, action);
  }

  // A bar chart made of buttons. The whole column or row is the button, so thin bars are easy to reach.
  // One Tab stop for each chart: the arrow keys move between its bars.
  function bars({ title, field, rows, name, unit, across = false, labels, onpick = (key) => pick(field, key), chosen = picked[field] }) {
    const top = Math.max(...rows.map((row) => row.value), 0) || 1;
    const start = Math.max(rows.findIndex((row) => row.key === chosen), 0);
    const nodes = rows.map((row, index) => {
      const text = `${name(row.key)}: ${amount(row.value)} ${unit}`;
      const node = h('button', {
        type: 'button', class: chosen && chosen !== row.key ? 'bar dim' : 'bar', 'data-key': row.key, 'data-f': `${title}-${row.key}`,
        'aria-label': text, 'aria-pressed': String(chosen === row.key), tabindex: index === start ? '0' : '-1', onclick: () => onpick(row.key),
      }, h('span', { class: 'mark' }));
      node.firstChild.style[across ? 'width' : 'height'] = `${(row.value / top) * (across ? 100 : 86)}%`;
      if (!across && row.value === top && rows.length > 1) node.append(h('b', {}, amount(row.value)));
      const label = labels?.(row.key, index);
      if (label) node.append(h('small', {}, label));
      hints(node, text);
      return node;
    });
    const move = (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      const target = step && nodes[nodes.indexOf(event.target) + step];
      if (!target) return;
      event.preventDefault();
      event.target.tabIndex = -1;
      target.tabIndex = 0;
      target.focus();
    };
    if (!rows.some((row) => row.value > 0)) return quiet('No records match these filters.');
    if (across) {
      return h('div', { class: 'rows', onkeydown: move }, rows.flatMap((row, index) => [
        h('span', { class: 'name' }, name(row.key)), nodes[index], h('span', { class: 'value' }, amount(row.value))]));
    }
    const chart = h('div', { class: 'columns', 'data-chart': title, onkeydown: move }, nodes);
    chart.addEventListener('scroll', () => scrolled.set(title, chart.scrollLeft));
    return chart;
  }

  function total(rows, key, value) {
    const sums = new Map();
    for (const row of rows) sums.set(key(row), (sums.get(key(row)) ?? 0) + value(row));
    return [...sums].map(([k, v]) => ({ key: k, value: v })).sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
  }

  const siteName = (id) => data.sites.get(id).site_name;
  const speciesName = (code) => data.species[code].name;

  // ---------------------------------------------------------------- next work
  const test = (output) => data.next.accuracy.find((row) => row.output === output);
  const datesTested = () => typeof test('gap')?.typical_error === 'number' && `Half of the tested dates were within ${count(Math.round(test('gap').typical_error), 'day')}.`;

  function itemsFor() {
    return data.next.items.filter((item) => siteFits(item) && (!picked.species || item.species.some((s) => s.code === picked.species))
      && (!picked.work || item.techniques.some((t) => t.code === picked.work)));
  }

  function when(item) {
    if (item.basis === 'order') return item.from_on === item.to_on ? date(item.from_on) : `${date(item.from_on)} to ${date(item.to_on)}`;
    const days = Math.round((localDate(item.to_on) - localDate(item.next_on)) / 86400000);
    return `Around ${date(item.next_on)}, give or take ${count(days, 'day')}`;
  }

  function itemRow(item) {
    const likely = item.species.slice(0, 3).map((s) => s.name).join(', ');
    return h('li', {}, h('button', { type: 'button', class: 'item', 'data-f': `item-${item.site_id}-${item.series}`, 'data-site': item.site_id, onclick: () => pick('site', item.site_id) },
      h('span', { class: 'head' }, h('b', {}, item.site_name), mark(item.state)),
      h('span', {}, when(item)),
      item.best_day && h('span', {}, `Suitable day: ${date(item.best_day, { weekday: 'short', day: 'numeric', month: 'short' })}`),
      likely && h('span', { class: 'quiet' }, likely),
      item.latitude === null && h('span', { class: 'quiet' }, 'No location')));
  }

  const itemList = (key, items) => [h('ul', { class: 'items' }, firstOf(key, items).map(itemRow)), more(key, items.length)];

  function itemCard(item) {
    const chances = (rows, name) => rows.map((row) => (row.chance === null ? name(row) : `${name(row)} ${Math.round(row.chance * 100)}%`)).join(', ');
    const mixError = test('mix')?.[test('mix').method === 'model' ? 'model_error' : 'simple_error'];
    const label = (rows, name) => (rows[0]?.chance === null ? `${name} asked for` : `Likely ${name.toLowerCase()}`);
    const facts = [
      [item.basis === 'order' ? 'Asked for' : 'Forecast date', when(item)],
      ['Suitable day', item.best_day ? `${date(item.best_day, { weekday: 'long', day: 'numeric', month: 'long' })}. ${item.day_reason}` : item.day_reason],
      [label(item.species, 'Species'), chances(item.species, (s) => s.name)],
      [label(item.techniques, 'Techniques'), chances(item.techniques, (t) => words(t.code))],
      ['Hours', [item.requested_hours !== null && `${amount(item.requested_hours)} requested`, item.hours !== null && `${amount(item.hours)} usual`].filter(Boolean).join(', ')],
      ['Tank mix', item.mix_l !== null && (item.mix_l ? `About ${amount(item.mix_l)} litres${mixError === undefined ? '' : `, average error ${amount(mixError)}`}` : 'Usually none')],
      ['Order', item.order_id],
    ];
    return h('article', { class: 'card', 'aria-label': `Next work at ${item.site_name}` },
      h('p', { class: 'head' }, h('b', {}, item.basis === 'order' ? 'From a work order' : 'Forecast'), mark(item.state)),
      h('dl', {}, facts.filter(([, value]) => value).flatMap(([name, value]) => [h('dt', {}, name), h('dd', {}, value)])),
      h('ul', { class: 'why', 'aria-label': 'Why' }, item.why.map((reason) => h('li', {}, reason))));
  }

  function siteHeader() {
    const site = data.sites.get(picked.site);
    return h('header', { class: 'site' }, h('h2', {}, site.site_name),
      quiet([site.lga_name ?? 'No council', site.client_id, site.latitude === null && 'No location'].filter(Boolean).join(' · ')));
  }

  function requestedAndDone() {
    const orders = data.orders.filter((order) => order.site_id === picked.site).sort((a, b) => b.scheduled_on.localeCompare(a.scheduled_on));
    return section('Requested and done',
      orders.length ? table('Requested and done', ['Requested for', 'Status', 'Hours asked', 'Hours logged'], firstOf('orders', orders).map((order) => [
        date(order.scheduled_on), words(order.status), order.requested_hours === null ? '–' : amount(order.requested_hours), order.hours ? amount(order.hours) : '–']))
        : quiet('No work orders for this site.'), more('orders', orders.length));
  }

  function accuracy() {
    const names = { gap: 'Date', hours: 'Hours', mix: 'Litres of mix', species: 'Species', techniques: 'Techniques' };
    const rows = data.next.accuracy;
    if (!rows.length) return quiet('The forecast has not been made yet.');
    const error = (row) => {
      const value = row.method === 'model' ? row.model_error : row.simple_error;
      if (value === null) return 'Not tested';
      return row.output === 'species' || row.output === 'techniques' ? `${Math.round((1 - value) * 100)}% match` : `${amount(value)} ${{ gap: 'days', hours: 'hours', mix: 'litres' }[row.output]}`;
    };
    const { test_from: from, test_to: to } = rows[0];
    return fold('accuracy', 'How good is the forecast?',
      quiet(rows[0].records ? `Tested on ${count(rows[0].records, 'visit')} from ${date(from)} to ${date(to)} that it had not seen. ${datesTested() || ''} A model is used only when it is clearly better than the simple rule.`
        : 'There are not enough recent visits to test it yet.'),
      table('Forecast accuracy', ['Forecast', 'Average error', 'Made with'], rows.map((row) => [names[row.output], error(row), row.method === 'model' ? 'Model' : row.simple_rule])));
  }

  function drawNext() {
    const items = itemsFor();
    const parts = [];
    if (picked.site) {
      parts.push(siteHeader(), ...(items.length ? items.map(itemCard) : [quiet('No next work is known for this site.')]), requestedAndDone());
    } else {
      const orders = items.filter((item) => item.basis === 'order');
      const forecasts = items.filter((item) => item.basis === 'forecast' && ['due_now', 'coming'].includes(item.state));
      const check = items.filter((item) => item.state === 'check_records');
      const ended = items.filter((item) => item.state === 'may_have_ended');
      parts.push(
        h('div', { class: 'tiles' }, tile('Overdue', whole.format(items.filter((i) => i.state === 'overdue').length)),
          tile('Due now', whole.format(items.filter((i) => i.state === 'due_now').length)), tile('Coming', whole.format(items.filter((i) => i.state === 'coming').length))),
        section('Asked for by a work order', orders.length ? itemList('by-order', orders) : quiet('No open orders match these filters.')),
        section('Forecast from past visits', datesTested() && quiet(datesTested()),
          forecasts.length ? itemList('by-forecast', forecasts) : quiet('No forecasts match these filters.')),
        check.length ? fold('check', `Check the records (${whole.format(check.length)})`, quiet('The expected date has passed. The work may be done and not yet recorded.'), itemList('check-list', check)) : null,
        ended.length ? fold('ended', `May have ended (${whole.format(ended.length)})`, quiet('No visit for a long time.'), itemList('ended-list', ended)) : null);
    }
    parts.push(accuracy(), quiet(data.next.notice, ' ', data.next.limits_note), credit());
    return parts;
  }

  // ---------------------------------------------------------------- species
  // The last 12 months of complete records against the 12 months before, so both hold the same seasons.
  function compare() {
    const end = data.complete_until;
    const middle = addDays(end, -365);
    const start = addDays(end, -730);
    const sites = new Map();
    for (const visit of visitsFor()) {
      if (visit.worked_on > end || visit.worked_on <= start) continue;
      const site = sites.get(visit.site_id) ?? sites.set(visit.site_id, { before: [], after: [] }).get(visit.site_id);
      site[visit.worked_on > middle ? 'after' : 'before'].push(visit);
    }
    return { start, middle, end, sites: new Map([...sites].filter(([, { before, after }]) => before.length >= 2 && after.length >= 2)) };
  }

  const MEASURES = { 'Weed species': (visit) => visit.species.length, 'Litres of tank mix': (visit) => visit.mix_l };

  function drawChange() {
    const { start, middle, end, sites } = compare();
    const title = 'Is the land improving?';
    const period = `${date(addDays(start, 1))} to ${date(middle)}, against ${date(addDays(middle, 1))} to ${date(end)}.`;
    const warning = quiet('An indirect sign only. It also changes with the budget, the contract, the weather and how crews write their records. Hours are left out, because they mostly repeat the hours requested.');
    if (!sites.size) return section(title, quiet(picked.site ? 'This site needs at least two visits in each of the last two years.' : 'No site has two visits in each of the last two years with these filters.'));
    if (picked.site) {
      const { before, after } = sites.get(picked.site);
      const seen = (visits) => new Set(visits.flatMap((visit) => visit.species));
      const [old, now] = [seen(before), seen(after)];
      const list = (codes) => codes.map(speciesName).sort().join(', ') || 'None';
      return section(title, quiet('Average for each visit. ', period),
        table(title, ['For each visit', 'Year before', 'Last year'], Object.entries(MEASURES).map(([name, value]) => [name, amount(mean(before, value)), amount(mean(after, value))])),
        h('dl', {}, h('dt', {}, 'Not recorded in the last year'), h('dd', {}, list([...old].filter((code) => !now.has(code)))),
          h('dt', {}, 'New in the last year'), h('dd', {}, list([...now].filter((code) => !old.has(code))))), warning);
    }
    const rows = Object.entries(MEASURES).map(([name, value]) => {
      const tally = { fewer: 0, same: 0, more: 0 };
      for (const { before, after } of sites.values()) {
        const [old, now] = [mean(before, value), mean(after, value)];
        if (!old && !now) continue;
        tally[now < old * 0.9 ? 'fewer' : now > old * 1.1 ? 'more' : 'same'] += 1;
      }
      return [name, whole.format(tally.fewer), whole.format(tally.same), whole.format(tally.more)];
    });
    return section(title, quiet(`${count(sites.size, 'site')} with at least two visits in both years. Average for each visit: ${period}`),
      table(title, ['For each visit', 'Fewer', 'Similar', 'More'], rows), quiet('Similar means within 10%.'), warning);
  }

  function drawCover() {
    if (!picked.site) return null;
    const slot = section('Weed cover', quiet('Loading'));
    const site = picked.site;
    detail(site).then(({ cover }) => {
      if (!cover.length) return slot.replaceChildren(h('h3', {}, 'Weed cover'), quiet('No cover was recorded here. This fills when the company sends it with a work log.'));
      const rows = new Map();
      for (const row of cover) rows.set(row.species_code, [...(rows.get(row.species_code) ?? []), row]);
      const show = (row) => `${amount(row.cover_pct)}% (${date(row.worked_on, { month: 'short', year: 'numeric' })})`;
      return slot.replaceChildren(h('h3', {}, 'Weed cover'), table('Weed cover', ['Species', 'First record', 'Latest record'], [...rows].map(([code, list]) => [speciesName(code), show(list[0]), show(list.at(-1))])));
    }).catch(fail);
    return slot;
  }

  const details = new Map();
  function detail(site) {
    if (!details.has(site)) details.set(site, get('site_detail', { p_site: site }).catch((error) => { details.delete(site); throw error; }));
    return details.get(site);
  }

  function drawSpecies() {
    const visits = visitsFor('species');
    const found = total(visits.flatMap((visit) => visit.species), (code) => code, () => 1);
    const chosen = picked.species;
    // The chosen species stays in view, even when it is far down the list.
    const rows = firstOf('species', found);
    if (chosen && !rows.some((row) => row.key === chosen)) rows.push(found.find((row) => row.key === chosen) ?? { key: chosen, value: 0 });
    return [
      picked.site && siteHeader(),
      section('Species at visits', quiet(`${count(found.length, 'species', 'species')} over ${count(visits.length, 'visit')}. Choose one to filter the map and every tab.`),
        bars({ title: 'Species at visits', field: 'species', rows, name: speciesName, unit: 'visits', across: true }), more('species', found.length),
        chosen && h('p', {}, h('b', {}, speciesName(chosen)), ' ', h('i', {}, data.species[chosen].botanical_name))),
      drawChange(), drawCover(),
      quiet('The map shows public sightings from the Atlas of Living Australia, not the company\'s own records.'),
    ];
  }

  // ---------------------------------------------------------------- work
  function drawWork() {
    const hours = measure === 'hours';
    const tank = measure === 'tank';
    const unit = hours ? 'hours' : 'litres';
    const noun = hours ? 'Hours' : tank ? 'Tank mix' : `Mix with ${measure}`;
    const rowsFor = (except) => (hours ? logsFor(except) : tank ? visitsFor(except).map((v) => ({ site: v.site, month: v.worked_on.slice(0, 7), value: v.mix_l }))
      : chemicalsFor(except).filter((use) => use.ingredient === measure));
    const value = (row) => (hours ? row.hours : tank ? row.value : row.mix_l);
    const logs = logsFor();
    const bySite = total(rowsFor('site'), (row) => row.site.site_id, value).filter((row) => row.value > 0);
    const known = new Map(total(rowsFor('month'), (row) => row.month, value).map((row) => [row.key, row.value]));
    const byMonth = data.months.map((key) => ({ key, value: known.get(key) ?? 0 }));
    const uses = new Map();
    for (const use of chemicalsFor()) {
      const row = uses.get(use.ingredient) ?? { mix: 0, ml: 0, g: 0, orders: new Set() };
      row.mix += use.mix_l; row.ml += use.product_ml; row.g += use.product_g; row.orders.add(use.order_id);
      uses.set(use.ingredient, row);
    }
    const product = ({ ml, g }) => [ml && `${amount(ml / 1000)} L`, g && `${amount(g / 1000)} kg`].filter(Boolean).join(', ') || '–';
    const ingredients = [...new Set(data.chemicals.map((use) => use.ingredient))].sort();
    const select = h('select', { 'data-f': 'measure', onchange: (event) => { measure = event.target.value; draw(); } },
      new Option('Hours', 'hours'), new Option('Tank mix, litres', 'tank'), ...ingredients.map((name) => new Option(`Mix with ${name}, litres`, name)));
    select.value = measure;
    const sum = bySite.reduce((all, row) => all + row.value, 0);
    let half = 0;
    for (let running = 0; running < sum / 2; half += 1) running += bySite[half].value;
    const place = bySite.findIndex((row) => row.key === picked.site);
    const finding = place >= 0 ? `${siteName(picked.site)}: ${amount(bySite[place].value)} ${unit}, number ${place + 1} of ${count(bySite.length, 'site')}.`
      : bySite.length > 1 ? `${whole.format(half)} of ${count(bySite.length, 'site')} took half of the ${unit}.` : '';
    return [
      picked.site && siteHeader(),
      h('div', { class: 'tiles' }, tile('Work logs', whole.format(logs.length)), tile('Hours', whole.format(logs.reduce((all, log) => all + log.hours, 0))),
        tile('Sites', whole.format(new Set(logs.map((log) => log.site.site_id)).size)), tile('Tank mix', `${whole.format(visitsFor().reduce((all, v) => all + v.mix_l, 0))} L`)),
      h('label', { class: 'measure' }, 'Show ', select),
      section(`${noun} by site`, finding && quiet(finding), bars({ title: 'By site', field: 'site', rows: bySite, name: siteName, unit })),
      section(`${noun} by month`, bars({ title: 'By month', field: 'month', rows: byMonth, name: month, unit, labels: (key, index) => (key.endsWith('-01') || index === 0) && key.slice(0, 4) })),
      hours && section('Hours by works', bars({ title: 'By works', field: 'work', rows: total(logsFor('work'), (log) => log.activity, (log) => log.hours), name: words, unit, across: true })),
      section('Chemicals', uses.size ? table('Chemicals', ['Ingredient', 'Tank mix', 'Product', 'Orders'], [...uses].sort((a, b) => b[1].orders.size - a[1].orders.size || a[0].localeCompare(b[0]))
        .map(([name, row]) => [words(name), `${amount(row.mix)} L`, product(row), whole.format(row.orders.size)])) : quiet('No chemicals match these filters.'),
        quiet('One tank can hold several ingredients, so the litres of mix must not be added together. Tank mix counts the largest ingredient of each day, so a day with several tanks can be counted low. ', data.chemical_notice, '.')),
      quiet(`Includes ${count(new Set(logs.filter((log) => log.site.latitude === null).map((log) => log.site.site_id)).size, 'site')} with no location, which the map cannot show.`),
    ];
  }

  // ---------------------------------------------------------------- weather
  function credit() {
    if (demo) return quiet('Illustrative forecast and simulated weather. Do not use for field decisions.');
    const { text, url, licence, saved_at: saved } = data.weather.credit;
    const age = saved ? `Last update ${new Date(saved).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : 'No weather has been saved yet.';
    if (!url) return quiet(`${text}. ${age}`);
    return quiet(h('a', { href: url, target: '_blank', rel: 'noopener' }, text), ` (${licence}). ${age}`);
  }

  function drawWeather() {
    const councils = new Map(data.weather.days.map((day) => [day.lga_code, day.lga_name]));
    if (!councils.size) return [quiet('No weather forecast is saved. Next work still shows dates, without a suitable day.'), credit()];
    if (!councils.has(weatherCouncil)) {
      const due = total(data.next.items.filter((item) => councils.has(item.lga_code) && ['overdue', 'due_now'].includes(item.state)), (item) => item.lga_code, () => 1);
      weatherCouncil = due[0]?.key ?? councils.keys().next().value;
    }
    const select = h('select', { 'data-f': 'council', onchange: (event) => { weatherCouncil = event.target.value; draw(); } },
      ...[...councils].sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => new Option(name, code)));
    select.value = weatherCouncil;
    const days = data.weather.days.filter((day) => day.lga_code === weatherCouncil);
    const kinds = ['chemical_spray', 'cut_and_paint', 'any'];
    const work = (day, code) => {
      const { good_hours: good, enough } = day.work?.[code] ?? {};
      return good === undefined ? '–' : h('span', { class: enough ? 'good' : 'poor' }, `${enough ? '✓ ' : ''}${good} h`);
    };
    const limit = (rule) => [words(rule.technique === 'any' ? 'other_work' : rule.technique), `${rule.min_wind_kmh} to ${rule.max_wind_kmh}`, rule.max_gust_kmh, `${rule.max_temperature_c}°`, `${rule.dry_hours_after} h`, `${rule.hours_needed} h`];
    const ready = itemsFor().filter((item) => item.lga_code === weatherCouncil && item.best_day);
    return [
      h('label', { class: 'measure' }, 'Council ', select),
      section('Working hours by day', quiet('Hours from 7 am to 5 pm inside the limits. ✓ marks a day with enough of them.'),
        table('Working hours by day', ['Day', 'Temp', 'Rain', 'Wind (gust)', 'Spray', 'Cut, paint', 'Other'], days.map((day) => [
          date(day.day, { weekday: 'short', day: 'numeric', month: 'short' }), `${whole.format(day.min_c)}–${whole.format(day.max_c)}°`, `${amount(day.rain_mm)} mm`,
          `${whole.format(day.wind_kmh)} (${whole.format(day.gust_kmh)})`, ...kinds.map((code) => work(day, code))])), quiet('Wind in km/h.')),
      section('Work with a suitable day', ready.length ? itemList('ready', ready.sort((a, b) => a.best_day.localeCompare(b.best_day))) : quiet('No next work in this council has a suitable day.')),
      fold('limits', 'Limits used', quiet(data.weather.limits_note), table('Limits used', ['Work', 'Wind km/h', 'Gust', 'Max', 'Dry after', 'Needed'], data.weather.limits.map(limit))),
      credit(),
    ];
  }

  // ---------------------------------------------------------------- drawing
  function drawFilters() {
    const logs = data.logs;
    const sites = [...data.sites.values()].filter((site) => !picked.client || site.client_id === picked.client);
    const choose = (label, field, all, options) => {
      const select = h('select', { 'aria-label': label, 'data-f': `filter-${field}`, onchange: (event) => { picked[field] = ''; pick(field, event.target.value); } }, new Option(all, ''), ...options);
      select.value = picked[field];
      return h('label', {}, h('span', { 'aria-hidden': 'true' }, label), select);
    };
    view.filters.replaceChildren(
      choose('Client', 'client', 'All clients', [...new Set([...data.sites.values()].map((site) => site.client_id))].sort().map((name) => new Option(name))),
      choose('Site', 'site', 'All sites', sites.map((site) => new Option(site.site_name, site.site_id))),
      choose('Works', 'work', 'All works', [...new Set(logs.map((log) => log.activity))].sort().map((code) => new Option(words(code), code))));
    const chip = (field, text) => picked[field] && h('button', { type: 'button', class: 'chip', 'data-f': `chip-${field}`, 'aria-label': `Remove filter ${text}`, onclick: () => pick(field, picked[field]) }, text, ' ×');
    view.chips.replaceChildren(...[picked.species && chip('species', speciesName(picked.species)), picked.month && chip('month', month(picked.month)),
      Object.values(picked).some(Boolean) && h('button', { type: 'button', class: 'link', onclick: clear }, 'Clear filters')].filter(Boolean));
  }

  function drawTabs() {
    const keys = Object.keys(TABS);
    view.tabs.replaceChildren(...keys.map((key) => h('button', {
      type: 'button', role: 'tab', id: `tengu-tab-${key}`, 'data-f': `tab-${key}`, 'aria-selected': String(tab === key), 'aria-controls': 'tengu-tabpanel', tabindex: tab === key ? '0' : '-1',
      onclick: () => openTab(key),
      onkeydown: (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (step) { event.preventDefault(); openTab(keys[(keys.indexOf(key) + step + keys.length) % keys.length]); view.tabs.querySelector('[aria-selected="true"]').focus(); }
      },
    }, TABS[key])));
    view.body.setAttribute('aria-labelledby', `tengu-tab-${tab}`);
  }

  function draw() {
    if (closed || !data) return;
    const focused = root.contains(document.activeElement) && document.activeElement.dataset.f;
    const top = view.body.scrollTop;
    view.tip.hidden = true;
    drawFilters();
    drawTabs();
    view.body.replaceChildren(...{ next: drawNext, species: drawSpecies, work: drawWork, weather: drawWeather }[tab]().flat().filter(Boolean));
    view.body.scrollTop = top;
    for (const chart of view.body.querySelectorAll('[data-chart]')) {
      chart.scrollLeft = scrolled.get(chart.dataset.chart) ?? 0;
      const chosen = chart.querySelector('[aria-pressed="true"]');
      if (!chosen) continue;
      const [bar, frame] = [chosen.getBoundingClientRect(), chart.getBoundingClientRect()];
      if (bar.left < frame.left || bar.right > frame.right) chart.scrollLeft += bar.left - frame.left - frame.width / 2;
    }
    if (focused) root.querySelector(`[data-f="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  function fail(error) {
    if (closed) return;
    console.error(error);
    view.body.prepend(h('p', { role: 'alert', class: 'problem' }, 'Tengu could not load this view. Check that all services are running. ',
      h('button', { type: 'button', class: 'link', onclick: start }, 'Try again')));
  }

  function start() {
    view.body.replaceChildren(quiet('Loading'));
    load().then(draw).catch((error) => { view.body.replaceChildren(); fail(error); });
  }

  // A click on the map selects a feature, and its site opens in the panel.
  const stop = app.onSelectionChange?.(({ features }) => {
    const site = features[0]?.properties?.site_id;
    if (data?.sites.has(site) && site !== picked.site) pick('site', site, { fromMap: true });
  });
  start();
  return () => { closed = true; stop?.(); };
}

let undo = [];

export default {
  id: ID,
  name: 'Tengu',
  version: '0.2.0',
  pluginApiVersion: '^1.0.0',
  // Without this, GeoLibre collapses the panel whenever a project opens.
  restoresPanelCollapseState: true,
  activate(app) {
    undo = [app.registerRightPanel({ id: ID, title: 'Tengu', dock: 'replace-style', defaultWidth: 430, render: (container) => createPanel(app, container) })];
    app.openRightPanel(ID);
  },
  deactivate(app) {
    app.closeRightPanel(ID);
    undo.forEach((action) => action());
  },
};
