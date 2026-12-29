// The functions behind the Tengu panel, for the mock server. Invented data only.
import { species, sites, workOrders, workLogs } from './data.mjs';

const speciesByCode = new Map(species.map((s) => [s.species_code, s]));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const credit = { text: 'Weather data by Open-Meteo.com', url: 'https://open-meteo.com/', licence: 'CC BY 4.0', saved_at: new Date().toISOString() };
const limitsNote = 'Example limits. A qualified person must set them.';
const councilName = (code) => `Council ${code}`;
// The last site has no location, so the totals must count more than the map can show.
const place = (site) => ({
  site_id: site.site_id, site_name: site.site_name, client_id: site.client_id, lga_code: site.lga_code, lga_name: councilName(site.lga_code),
  longitude: site === sites.at(-1) ? null : site.lon, latitude: site === sites.at(-1) ? null : site.lat,
});

export function records() {
  const hours = new Map();
  const first = new Map();
  for (const log of workLogs) {
    hours.set(log.order_id, (hours.get(log.order_id) ?? 0) + log.hours);
    if (!first.has(log.order_id) || log.worked_on < first.get(log.order_id)) first.set(log.order_id, log.worked_on);
  }
  const sprayed = workOrders.filter((order) => hours.has(order.order_id) && order.tasks.some((task) => task.active_ingredient));
  return {
    label: 'Sample data', complete_until: '2026-10-26', chemical_notice: 'Example only, not application advice',
    sites: sites.map(place),
    species: Object.fromEntries(species.map((s) => [s.species_code, { name: s.common_name, botanical_name: s.botanical_name }])),
    orders: workOrders.map((order) => ({
      order_id: order.order_id, site_id: order.site_id, scheduled_on: order.scheduled_on, due_on: null, status: order.status, requested_hours: 12,
      worked_on: first.get(order.order_id) ?? null, hours: hours.get(order.order_id) ?? 0, mix_l: sprayed.includes(order) ? 40 : 0, species: order.species_codes,
    })),
    logs: workLogs.map(({ order_id, worked_on, activity, hours: worked }) => ({ order_id, worked_on, activity, hours: worked })),
    chemicals: sprayed.flatMap((order) => ['glyphosate', 'marker dye'].map((ingredient) => ({
      order_id: order.order_id, month: first.get(order.order_id).slice(0, 7), ingredient, mix_l: 40, product_ml: 200, product_g: 0,
    }))),
  };
}

const willow = { code: 'willow', chance: 0.6, name: 'Willow', botanical_name: speciesByCode.get('willow').botanical_name };
const item = (index, state, basis, from, next, to) => ({
  ...place(sites[index]), series: '', state, basis, from_on: day(from), next_on: day(next), to_on: day(to), order_id: basis === 'order' ? `WO-9${index}` : null,
  visits: 5, last_on: day(-60), hours: 14, requested_hours: basis === 'order' ? 12 : null, mix_l: index % 2 ? 0 : 40,
  species: [willow], techniques: [{ code: 'chemical_spray', chance: 1 }],
  best_day: state === 'due_now' ? day(2) : null, day_reason: state === 'due_now' ? 'First day with enough working hours inside the limits.' : 'No suitable day in the weather forecast.',
  why: [basis === 'order' ? 'An order asks for this work' : 'Forecast from 5 past visits'],
});

export function nextWork() {
  const row = (output, unit, simple, model, method, rule) => ({
    output, unit, method, simple_rule: rule, simple_error: simple, model_error: model, typical_error: output === 'gap' ? 20 : null, records: 434,
    test_from: '2026-04-29', test_to: '2026-10-26',
  });
  return {
    items: [item(0, 'overdue', 'order', -40, -40, -12), item(1, 'due_now', 'forecast', -15, 5, 25), item(2, 'check_records', 'forecast', -60, -40, -20),
      item(3, 'coming', 'forecast', 20, 40, 60), item(5, 'coming', 'order', 10, 10, 38), item(4, 'may_have_ended', 'forecast', -420, -400, -380)],
    accuracy: [row('gap', 'days', 74, 70, 'simple', 'The usual (median) gap between past visits'), row('hours', 'hours', 5.8, 5.7, 'simple', 'The same as the last visit'),
      row('mix', 'litres', 52, 48, 'simple', 'The usual (median) of past visits'), row('species', 'share wrong', 0.58, 0.51, 'model', 'Seen at half or more of past visits'),
      row('techniques', 'share wrong', 0.43, 0.45, 'simple', 'Used at the last visit')],
    notice: 'Based on what was usually done here. Not a recommendation of the best treatment, and not application advice.',
    limits_note: limitsNote, records_complete_until: '2026-10-26', made_at: credit.saved_at, weather: credit,
  };
}

export function nextWorkGeojson() {
  const group = { overdue: 'Due or overdue', due_now: 'Due or overdue', coming: 'Coming', check_records: 'Check the records' };
  return {
    type: 'FeatureCollection',
    features: nextWork().items.filter((i) => i.longitude !== null && group[i.state]).map((i) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [i.longitude, i.latitude] },
      properties: { site_id: i.site_id, site_name: i.site_name, client_id: i.client_id, state: i.state, group: group[i.state], species: 'Willow', techniques: 'chemical_spray' },
    })),
  };
}

export function weather() {
  const rule = (technique) => ({ technique, min_wind_kmh: 3, max_wind_kmh: 15, max_gust_kmh: 25, max_rain_mm: 0, max_temperature_c: 28, dry_hours_after: 4, hours_needed: 4 });
  const good = (hours) => ({ good_hours: hours, enough: hours >= 4 });
  return {
    credit, limits_note: limitsNote, limits: ['any', 'chemical_spray', 'cut_and_paint'].map(rule),
    days: [...new Set(sites.map((site) => site.lga_code))].sort().flatMap((code) => Array.from({ length: 14 }, (_, index) => ({
      lga_code: code, lga_name: councilName(code), day: day(index), min_c: 11.2, max_c: 24.8, rain_mm: index % 3, rain_chance: 10, wind_kmh: 12, gust_kmh: 22,
      work: { any: good(10), chemical_spray: good(index % 3 ? 1 : 6), cut_and_paint: good(5) },
    }))),
  };
}

export function siteDetail(id) {
  const cover = id === sites[0].site_id ? [['2026-07-01', 40], ['2026-10-01', 15]] : [];
  return { site: sites.some((site) => site.site_id === id) ? place(sites.find((site) => site.site_id === id)) : null, visits: [], species: [], notice: 'Example only, not application advice',
    cover: cover.map(([worked_on, cover_pct]) => ({ worked_on, cover_pct, species_code: 'willow' })) };
}
