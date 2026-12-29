// Local mock HTTP server for Tengu on 127.0.0.1:8512.
// Implements the API shapes, filters, gap calculation, and token checks from docs/contract.md.
// It serves the real Tengu panel from web/plugin/, inside a stand-in for GeoLibre.

import http from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { councils, species, sites, workOrders, workLogs, sightings, STATUSES, OPEN_STATUSES } from './data.mjs';
import { verifyAuthHeader } from './tokens.mjs';
import { records, nextWork, nextWorkGeojson, weather, siteDetail } from './panel.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.MOCK_PORT ?? 8512);

const councilByCode = new Map(councils.map((c) => [c.lga_code, c]));
const sortedCouncils = [...councils].sort((a, b) => a.lga_code.localeCompare(b.lga_code));
const speciesByCode = new Map(species.map((s) => [s.species_code, s]));
const siteById = new Map(sites.map((s) => [s.site_id, s]));

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value) {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function round1(n) {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

// Precompute normalised records once so MOCK_LARGE=1 responds quickly.
const sightingRecords = sightings.map((s) => {
  const sp = speciesByCode.get(s.species_code);
  const council = councilByCode.get(s.lga_code);
  return {
    raw: s,
    feature: {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [round5(s.lon), round5(s.lat)],
      },
      properties: {
        sighting_id: s.sighting_id,
        species_code: s.species_code,
        common_name: sp.common_name,
        observed_on: s.observed_on,
        lga_code: s.lga_code,
        lga_name: council.lga_name,
        provider: s.provider,
        licence: s.licence,
        source_url: s.source_url,
      },
    },
  };
});

const orderRecords = workOrders.map((o) => {
  const site = siteById.get(o.site_id);
  const council = councilByCode.get(site.lga_code);
  const speciesSet = new Set(o.species_codes);
  const speciesNames = o.species_codes.map((code) => speciesByCode.get(code).common_name).join(', ');
  const taskNames = [...o.tasks]
    .sort((a, b) => a.task_no - b.task_no)
    .map((t) => t.task_type)
    .join(', ');
  const month = o.scheduled_on.slice(0, 7);
  return {
    raw: o,
    lga_code: site.lga_code,
    month,
    speciesSet,
    isOpen: OPEN_STATUSES.has(o.status),
    feature: {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [round5(site.lon), round5(site.lat)],
      },
      properties: {
        order_id: o.order_id,
        site_name: site.site_name,
        asset_type: site.asset_type,
        lga_code: site.lga_code,
        lga_name: council.lga_name,
        scheduled_on: o.scheduled_on,
        month,
        order_type: o.order_type,
        status: o.status,
        species: speciesNames,
        tasks: taskNames,
        description: o.description,
        operator: o.operator,
      },
    },
  };
});

const orderById = new Map(orderRecords.map((rec) => [rec.raw.order_id, rec]));
const logRecords = workLogs.map((log) => {
  const order = orderById.get(log.order_id);
  const site = siteById.get(order.raw.site_id);
  const { site_name, asset_type, lga_code, lga_name, species: names, operator } = order.feature.properties;
  return {
    raw: log,
    order,
    feature: {
      type: 'Feature',
      geometry: order.feature.geometry,
      properties: {
        ...log,
        activity_name: (log.activity[0].toUpperCase() + log.activity.slice(1)).replaceAll('_', ' '),
        site_id: site.site_id, client_id: site.client_id, site_name, asset_type, lga_code, lga_name, month: log.worked_on.slice(0, 7), species: names, operator,
      },
    },
  };
});

function filterLogs(filters) {
  if (filters.unknownSpecies || filters.unknownCouncil || filters.reversedDates) return [];
  return logRecords.filter(({ raw, order }) =>
    (!filters.pFrom || raw.worked_on >= filters.pFrom) &&
    (!filters.pTo || raw.worked_on <= filters.pTo) &&
    (!filters.pSpecies || order.speciesSet.has(filters.pSpecies)) &&
    (!filters.pCouncil || order.lga_code === filters.pCouncil));
}

function handleWorkLogsGeojson(filters) {
  return { type: 'FeatureCollection', features: filterLogs(filters).map((rec) => rec.feature) };
}

function summariseLogs(filters) {
  const rows = new Map();
  let hours = 0;
  const matched = filterLogs(filters);
  for (const { raw } of matched) {
    const row = rows.get(raw.activity) ?? { activity: raw.activity, logs: 0, hours: 0 };
    row.logs += 1;
    row.hours += raw.hours;
    hours += raw.hours;
    rows.set(raw.activity, row);
  }
  const byActivity = [...rows.values()].sort((a, b) => b.hours - a.hours || a.activity.localeCompare(b.activity));
  return { logs: matched.length, hours, by_activity: byActivity };
}

function parseFilters(searchParams) {
  const pFrom = searchParams.get('p_from') || null;
  const pTo = searchParams.get('p_to') || null;
  const pSpecies = searchParams.get('p_species') || null;
  const pCouncil = searchParams.get('p_council') || null;

  if (pFrom !== null && !isValidIsoDate(pFrom)) {
    return { error: 'Invalid p_from date; expected YYYY-MM-DD' };
  }
  if (pTo !== null && !isValidIsoDate(pTo)) {
    return { error: 'Invalid p_to date; expected YYYY-MM-DD' };
  }

  const unknownSpecies = pSpecies !== null && !speciesByCode.has(pSpecies);
  const unknownCouncil = pCouncil !== null && !councilByCode.has(pCouncil);
  const reversedDates = pFrom !== null && pTo !== null && pFrom > pTo;

  return { pFrom, pTo, pSpecies, pCouncil, unknownSpecies, unknownCouncil, reversedDates };
}

function filterSightings(filters, applyCouncil = true) {
  if (filters.unknownSpecies || filters.reversedDates) return [];
  if (applyCouncil && filters.unknownCouncil) return [];

  const result = [];
  for (let i = 0; i < sightingRecords.length; i += 1) {
    const rec = sightingRecords[i];
    const s = rec.raw;
    if (filters.pFrom && s.observed_on < filters.pFrom) continue;
    if (filters.pTo && s.observed_on > filters.pTo) continue;
    if (filters.pSpecies && s.species_code !== filters.pSpecies) continue;
    if (applyCouncil && filters.pCouncil && s.lga_code !== filters.pCouncil) continue;
    result.push(rec);
  }
  return result;
}

function filterOrders(filters, applyCouncil = true) {
  if (filters.unknownSpecies || filters.reversedDates) return [];
  if (applyCouncil && filters.unknownCouncil) return [];

  const result = [];
  for (let i = 0; i < orderRecords.length; i += 1) {
    const rec = orderRecords[i];
    const o = rec.raw;
    if (filters.pFrom && o.scheduled_on < filters.pFrom) continue;
    if (filters.pTo && o.scheduled_on > filters.pTo) continue;
    if (filters.pSpecies && !rec.speciesSet.has(filters.pSpecies)) continue;
    if (applyCouncil && filters.pCouncil && rec.lga_code !== filters.pCouncil) continue;
    result.push(rec);
  }
  return result;
}

function buildCouncilRows(filters) {
  // Per docs/contract.md: an unknown species or council gives empty lists (councils included).
  if (filters.unknownSpecies || filters.unknownCouncil) {
    return [];
  }

  // Shares always cover every council (period + species filters only).
  const allSightings = filterSightings(filters, false);
  const allOrders = filterOrders(filters, false);
  const totalSightings = allSightings.length;
  const totalOrders = allOrders.length;

  const sightingsByCouncil = new Map();
  for (let i = 0; i < allSightings.length; i += 1) {
    const code = allSightings[i].raw.lga_code;
    sightingsByCouncil.set(code, (sightingsByCouncil.get(code) ?? 0) + 1);
  }

  const ordersByCouncil = new Map();
  const openByCouncil = new Map();
  const sitesByCouncil = new Map();
  for (let i = 0; i < allOrders.length; i += 1) {
    const rec = allOrders[i];
    const code = rec.lga_code;
    ordersByCouncil.set(code, (ordersByCouncil.get(code) ?? 0) + 1);
    if (rec.isOpen) {
      openByCouncil.set(code, (openByCouncil.get(code) ?? 0) + 1);
    }
    let set = sitesByCouncil.get(code);
    if (!set) {
      set = new Set();
      sitesByCouncil.set(code, set);
    }
    set.add(rec.raw.site_id);
  }

  const targetCouncils = filters.pCouncil
    ? [councilByCode.get(filters.pCouncil)]
    : sortedCouncils;

  return targetCouncils.map((c) => {
    const sCount = sightingsByCouncil.get(c.lga_code) ?? 0;
    const oCount = ordersByCouncil.get(c.lga_code) ?? 0;
    const openCount = openByCouncil.get(c.lga_code) ?? 0;
    const siteCount = sitesByCouncil.get(c.lga_code)?.size ?? 0;
    const gap =
      totalSightings === 0 || totalOrders === 0
        ? null
        : round1((sCount / totalSightings - oCount / totalOrders) * 100);

    return {
      lga_code: c.lga_code,
      lga_name: c.lga_name,
      sightings: sCount,
      orders: oCount,
      open_orders: openCount,
      sites: siteCount,
      gap,
      geom: c.geom,
    };
  });
}

function handleCouncilsGeojson(filters) {
  const rows = buildCouncilRows(filters);
  return {
    type: 'FeatureCollection',
    features: rows.map((row) => ({
      type: 'Feature',
      geometry: row.geom,
      properties: {
        lga_code: row.lga_code,
        lga_name: row.lga_name,
        sightings: row.sightings,
        orders: row.orders,
        open_orders: row.open_orders,
        sites: row.sites,
        gap: row.gap,
      },
    })),
  };
}

function handleSightingsGeojson(filters) {
  const rows = filterSightings(filters, true);
  return {
    type: 'FeatureCollection',
    features: rows.map((rec) => rec.feature),
  };
}

function handleWorkOrdersGeojson(filters) {
  const rows = filterOrders(filters, true);
  return {
    type: 'FeatureCollection',
    features: rows.map((rec) => rec.feature),
  };
}

function handleSummary(filters) {
  const matchedSightings = filterSightings(filters, true);
  const matchedOrders = filterOrders(filters, true);

  const months = new Map();
  const statusCounts = new Map(STATUSES.map((st) => [st, 0]));
  const speciesOrders = new Map();
  const speciesSightings = new Map();
  const siteIds = new Set();
  let openOrders = 0;

  for (let i = 0; i < matchedOrders.length; i += 1) {
    const rec = matchedOrders[i];
    const m = rec.month;
    let bucket = months.get(m);
    if (!bucket) {
      bucket = { month: m, orders: 0, sightings: 0 };
      months.set(m, bucket);
    }
    bucket.orders += 1;
    statusCounts.set(rec.raw.status, statusCounts.get(rec.raw.status) + 1);
    siteIds.add(rec.raw.site_id);
    if (rec.isOpen) openOrders += 1;

    for (const code of rec.raw.species_codes) {
      speciesOrders.set(code, (speciesOrders.get(code) ?? 0) + 1);
    }
  }

  for (let i = 0; i < matchedSightings.length; i += 1) {
    const s = matchedSightings[i].raw;
    const m = s.observed_on.slice(0, 7);
    let bucket = months.get(m);
    if (!bucket) {
      bucket = { month: m, orders: 0, sightings: 0 };
      months.set(m, bucket);
    }
    bucket.sightings += 1;
    speciesSightings.set(s.species_code, (speciesSightings.get(s.species_code) ?? 0) + 1);
  }

  const byMonth = [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
  const byStatus = STATUSES.map((status) => ({
    status,
    orders: statusCounts.get(status),
  }));

  // Per docs/contract.md:
  // - by_species lists only rows with data.
  // - With p_species, by_species lists only that species, even when a matching order targets others.
  const targetSpecies = filters.pSpecies
    ? filters.unknownSpecies
      ? []
      : [speciesByCode.get(filters.pSpecies)]
    : species;

  const bySpecies = [];
  for (const sp of targetSpecies) {
    const oCount = speciesOrders.get(sp.species_code) ?? 0;
    const sCount = speciesSightings.get(sp.species_code) ?? 0;
    if (oCount === 0 && sCount === 0) continue;
    bySpecies.push({
      species_code: sp.species_code,
      common_name: sp.common_name,
      botanical_name: sp.botanical_name,
      orders: oCount,
      sightings: sCount,
    });
  }

  const byCouncil = buildCouncilRows(filters).map((r) => ({
    lga_code: r.lga_code,
    lga_name: r.lga_name,
    orders: r.orders,
    open_orders: r.open_orders,
    sites: r.sites,
    sightings: r.sightings,
    gap: r.gap,
  }));

  return {
    sample_data: true,
    totals: {
      orders: matchedOrders.length,
      open_orders: openOrders,
      sites: siteIds.size,
      sightings: matchedSightings.length,
    },
    by_month: byMonth,
    by_status: byStatus,
    by_species: bySpecies,
    by_council: byCouncil,
    work_logs: summariseLogs(filters),
  };
}

const file = (path, type) => ({ body: readFileSync(new URL(path, import.meta.url)), type: `${type}; charset=utf-8` });
const PAGES = {
  '/': file('./host.html', 'text/html'),
  '/tengu/theme.css': file('../../../web/theme.css', 'text/css'),
  '/tengu/plugin/index.js': file('../../../web/plugin/index.js', 'text/javascript'),
  '/tengu/plugin/style.css': file('../../../web/plugin/style.css', 'text/css'),
};

const RPC_HANDLERS = {
  councils_geojson: handleCouncilsGeojson,
  sightings_geojson: handleSightingsGeojson,
  work_orders_geojson: handleWorkOrdersGeojson,
  work_logs_geojson: handleWorkLogsGeojson,
  summary: handleSummary,
  records,
  next_work: nextWork,
  next_work_geojson: nextWorkGeojson,
  weather,
  site_detail: (filters, params) => siteDetail(params.get('p_site')),
};

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export function createMockServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (PAGES[pathname]) {
      if (method !== 'GET' && method !== 'HEAD') {
        return sendJson(res, 405, { message: 'Method not allowed' });
      }
      res.writeHead(200, {
        'Content-Type': PAGES[pathname].type,
        'Cache-Control': 'no-store',
      });
      res.end(method === 'HEAD' ? undefined : PAGES[pathname].body);
      return;
    }

    if (pathname.startsWith('/api/rpc/')) {
      if (method !== 'GET') {
        return sendJson(res, 405, { message: 'Read-only API' });
      }
      const fnName = pathname.slice('/api/rpc/'.length);
      const handler = RPC_HANDLERS[fnName];
      if (!handler) {
        return sendJson(res, 404, { message: `Unknown function: ${fnName}` });
      }
      const filters = parseFilters(url.searchParams);
      if (filters.error) {
        return sendJson(res, 400, { message: filters.error });
      }
      return sendJson(res, 200, handler(filters, url.searchParams));
    }

    if (pathname.startsWith('/rpc/')) {
      const auth = verifyAuthHeader(req.headers.authorization);
      if (!auth.ok) {
        return sendJson(res, auth.status, { message: auth.message });
      }
      if (method !== 'GET') {
        return sendJson(res, 405, { message: 'Read-only API' });
      }
      const fnName = pathname.slice('/rpc/'.length);
      const handler = RPC_HANDLERS[fnName];
      if (!handler) {
        return sendJson(res, 404, { message: `Unknown function: ${fnName}` });
      }
      const filters = parseFilters(url.searchParams);
      if (filters.error) {
        return sendJson(res, 400, { message: filters.error });
      }
      return sendJson(res, 200, handler(filters, url.searchParams));
    }

    if (
      pathname.startsWith('/api/') ||
      pathname === '/lga' ||
      pathname === '/species' ||
      pathname === '/sighting' ||
      pathname === '/site' ||
      pathname === '/work_order' ||
      pathname === '/work_log' ||
      pathname === '/partner_token' ||
      pathname.startsWith('/geo.') ||
      pathname.startsWith('/auth.')
    ) {
      const auth = verifyAuthHeader(req.headers.authorization);
      if (!auth.ok) {
        return sendJson(res, auth.status, { message: auth.message });
      }
      return sendJson(res, 403, { message: 'Direct table access is refused' });
    }

    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    sendJson(res, 404, { message: 'Not found' });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createMockServer();
  server.listen(PORT, HOST, () => {
    console.log(
      `Tengu mock server (${process.env.MOCK_LARGE === '1' ? 'large' : 'small'}) listening on http://${HOST}:${PORT}`,
    );
  });
}
