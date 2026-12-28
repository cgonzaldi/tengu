// Local mock HTTP server for Tengu on 127.0.0.1:8512.
// Implements the API shapes, filters, gap calculation, token checks, and mock page from docs/contract.md.

import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { councils, species, sites, workOrders, sightings, STATUSES, OPEN_STATUSES } from './data.mjs';
import { verifyAuthHeader } from './tokens.mjs';
import { renderMockPage } from './page.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.MOCK_PORT ?? 8512);

const councilByCode = new Map(councils.map((c) => [c.lga_code, c]));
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

  return { pFrom, pTo, pSpecies, pCouncil };
}

function filterSightings({ pFrom, pTo, pSpecies, pCouncil }, applyCouncil = true) {
  return sightings
    .filter((s) => {
      if (pFrom && s.observed_on < pFrom) return false;
      if (pTo && s.observed_on > pTo) return false;
      if (pSpecies && s.species_code !== pSpecies) return false;
      if (applyCouncil && pCouncil && s.lga_code !== pCouncil) return false;
      return true;
    })
    .sort((a, b) => a.sighting_id.localeCompare(b.sighting_id));
}

function filterOrders({ pFrom, pTo, pSpecies, pCouncil }, applyCouncil = true) {
  return workOrders
    .filter((o) => {
      const site = siteById.get(o.site_id);
      if (pFrom && o.scheduled_on < pFrom) return false;
      if (pTo && o.scheduled_on > pTo) return false;
      if (pSpecies && !o.species_codes.includes(pSpecies)) return false;
      if (applyCouncil && pCouncil && site.lga_code !== pCouncil) return false;
      return true;
    })
    .sort((a, b) => a.order_id.localeCompare(b.order_id));
}

function buildCouncilRows(filters) {
  // Shares always cover every council (period + species filters only).
  const allSightings = filterSightings(filters, false);
  const allOrders = filterOrders(filters, false);
  const totalSightings = allSightings.length;
  const totalOrders = allOrders.length;

  const targetCouncils = filters.pCouncil
    ? councils.filter((c) => c.lga_code === filters.pCouncil)
    : [...councils].sort((a, b) => a.lga_code.localeCompare(b.lga_code));

  return targetCouncils.map((c) => {
    const cSightings = allSightings.filter((s) => s.lga_code === c.lga_code);
    const cOrders = allOrders.filter((o) => siteById.get(o.site_id).lga_code === c.lga_code);
    const openOrders = cOrders.filter((o) => OPEN_STATUSES.has(o.status)).length;
    const distinctSites = new Set(cOrders.map((o) => o.site_id)).size;

    const gap =
      totalSightings === 0 || totalOrders === 0
        ? null
        : round1((cSightings.length / totalSightings - cOrders.length / totalOrders) * 100);

    return {
      lga_code: c.lga_code,
      lga_name: c.lga_name,
      sightings: cSightings.length,
      orders: cOrders.length,
      open_orders: openOrders,
      sites: distinctSites,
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
    features: rows.map((s) => {
      const sp = speciesByCode.get(s.species_code);
      const council = councilByCode.get(s.lga_code);
      return {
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
      };
    }),
  };
}

function handleWorkOrdersGeojson(filters) {
  const rows = filterOrders(filters, true);
  return {
    type: 'FeatureCollection',
    features: rows.map((o) => {
      const site = siteById.get(o.site_id);
      const council = councilByCode.get(site.lga_code);
      const speciesNames = [...o.species_codes]
        .map((code) => speciesByCode.get(code).common_name)
        .join(', ');
      const taskNames = [...o.tasks]
        .sort((a, b) => a.task_no - b.task_no)
        .map((t) => t.task_type)
        .join(', ');
      return {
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
          month: o.scheduled_on.slice(0, 7),
          order_type: o.order_type,
          status: o.status,
          species: speciesNames,
          tasks: taskNames,
          description: o.description,
          operator: o.operator,
        },
      };
    }),
  };
}

function handleSummary(filters) {
  const matchedSightings = filterSightings(filters, true);
  const matchedOrders = filterOrders(filters, true);

  const months = new Map();
  for (const o of matchedOrders) {
    const m = o.scheduled_on.slice(0, 7);
    const cur = months.get(m) ?? { month: m, orders: 0, sightings: 0 };
    cur.orders += 1;
    months.set(m, cur);
  }
  for (const s of matchedSightings) {
    const m = s.observed_on.slice(0, 7);
    const cur = months.get(m) ?? { month: m, orders: 0, sightings: 0 };
    cur.sightings += 1;
    months.set(m, cur);
  }

  const byMonth = [...months.values()].sort((a, b) => a.month.localeCompare(b.month));

  const statusCounts = new Map(STATUSES.map((st) => [st, 0]));
  for (const o of matchedOrders) {
    statusCounts.set(o.status, (statusCounts.get(o.status) ?? 0) + 1);
  }
  const byStatus = STATUSES.map((status) => ({
    status,
    orders: statusCounts.get(status) ?? 0,
  }));

  const targetSpecies = filters.pSpecies
    ? species.filter((sp) => sp.species_code === filters.pSpecies)
    : [...species].sort((a, b) => a.species_code.localeCompare(b.species_code));

  const bySpecies = targetSpecies.map((sp) => {
    const spOrders = matchedOrders.filter((o) => o.species_codes.includes(sp.species_code)).length;
    const spSightings = matchedSightings.filter((s) => s.species_code === sp.species_code).length;
    return {
      species_code: sp.species_code,
      common_name: sp.common_name,
      botanical_name: sp.botanical_name,
      orders: spOrders,
      sightings: spSightings,
    };
  });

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
      open_orders: matchedOrders.filter((o) => OPEN_STATUSES.has(o.status)).length,
      sites: new Set(matchedOrders.map((o) => o.site_id)).size,
      sightings: matchedSightings.length,
    },
    by_month: byMonth,
    by_status: byStatus,
    by_species: bySpecies,
    by_council: byCouncil,
  };
}

const RPC_HANDLERS = {
  councils_geojson: handleCouncilsGeojson,
  sightings_geojson: handleSightingsGeojson,
  work_orders_geojson: handleWorkOrdersGeojson,
  summary: handleSummary,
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

    // Web page at /
    if (pathname === '/' || pathname === '/index.html') {
      if (method !== 'GET' && method !== 'HEAD') {
        return sendJson(res, 405, { message: 'Method not allowed' });
      }
      const html = renderMockPage();
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(method === 'HEAD' ? undefined : html);
      return;
    }

    // Gateway path (/api/rpc/<fn>) — server side acts as viewer, no client token required.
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
      return sendJson(res, 200, handler(filters));
    }

    // Direct PostgREST-like path (/rpc/<fn>) — enforces token rules from docs/contract.md.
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
      return sendJson(res, 200, handler(filters));
    }

    // Any table or unexpected path on the API is refused.
    if (
      pathname.startsWith('/api/') ||
      pathname === '/lga' ||
      pathname === '/species' ||
      pathname === '/sighting' ||
      pathname === '/site' ||
      pathname === '/work_order' ||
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
    console.log(`Tengu mock server listening on http://${HOST}:${PORT}`);
  });
}
