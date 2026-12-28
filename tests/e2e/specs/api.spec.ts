import { expect, test } from '@playwright/test';
import {
  type CouncilProperties,
  fetchGatewayJson,
  type GeoJsonFeatureCollection,
  getApiUrl,
  getBaseUrl,
  maxDecimalPlacesInCoords,
  resolveTokens,
  type SightingProperties,
  type SummaryResponse,
  type WorkOrderProperties,
} from '../helpers/api';

const ALLOWED_ASSET_TYPES = new Set([
  'waterway',
  'wetland',
  'drain',
  'retarding_basin',
  'treatment_plant',
  'pump_station',
]);
const ALLOWED_STATUSES = ['planned', 'in_progress', 'completed', 'cancelled'];
const ALLOWED_ORDER_TYPES = new Set(['planned_maintenance', 'reactive']);
const ALLOWED_LICENCES = new Set(['CC-BY', 'CC0']);
const JWT_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;

const COUNCIL_KEYS = ['lga_code', 'lga_name', 'sightings', 'orders', 'open_orders', 'sites', 'gap'];
const SIGHTING_KEYS = [
  'sighting_id',
  'species_code',
  'common_name',
  'observed_on',
  'lga_code',
  'lga_name',
  'provider',
  'licence',
  'source_url',
];
const ORDER_KEYS = [
  'order_id',
  'site_name',
  'asset_type',
  'lga_code',
  'lga_name',
  'scheduled_on',
  'month',
  'order_type',
  'status',
  'species',
  'tasks',
  'description',
  'operator',
];

function computeGap(
  councilSightings: number,
  totalSightings: number,
  councilOrders: number,
  totalOrders: number,
): number | null {
  if (totalSightings === 0 || totalOrders === 0) return null;
  return Math.round((councilSightings / totalSightings - councilOrders / totalOrders) * 1000) / 10;
}

test.describe('API shapes and agreement', () => {
  test('councils_geojson has expected shape, rounded coordinates and stable ordering', async ({ request }) => {
    const first = await fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(
      request,
      'councils_geojson',
    );
    const second = await fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(
      request,
      'councils_geojson',
    );

    expect(first.type).toBe('FeatureCollection');
    expect(first.features.length).toBeGreaterThan(0);
    expect(second).toEqual(first);

    for (const feature of first.features) {
      expect(feature.type).toBe('Feature');
      expect(feature.geometry.type).toBe('MultiPolygon');
      expect(maxDecimalPlacesInCoords(feature.geometry.coordinates)).toBeLessThanOrEqual(5);
      for (const key of COUNCIL_KEYS) {
        expect(feature.properties).toHaveProperty(key);
      }
    }
  });

  test('sightings_geojson has expected shape, allowed licences and stable ordering', async ({ request }) => {
    const first = await fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(
      request,
      'sightings_geojson',
    );
    const second = await fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(
      request,
      'sightings_geojson',
    );

    expect(first.type).toBe('FeatureCollection');
    expect(second).toEqual(first);

    for (const feature of first.features) {
      expect(feature.type).toBe('Feature');
      expect(feature.geometry.type).toBe('Point');
      expect(maxDecimalPlacesInCoords(feature.geometry.coordinates)).toBeLessThanOrEqual(5);
      for (const key of SIGHTING_KEYS) {
        expect(feature.properties).toHaveProperty(key);
      }
      expect(feature.properties.observed_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(ALLOWED_LICENCES.has(feature.properties.licence)).toBe(true);
    }
  });

  test('work_orders_geojson has expected shape, allowed values and stable ordering', async ({ request }) => {
    const first = await fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(
      request,
      'work_orders_geojson',
    );
    const second = await fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(
      request,
      'work_orders_geojson',
    );

    expect(first.type).toBe('FeatureCollection');
    expect(second).toEqual(first);

    for (const feature of first.features) {
      expect(feature.type).toBe('Feature');
      expect(feature.geometry.type).toBe('Point');
      expect(maxDecimalPlacesInCoords(feature.geometry.coordinates)).toBeLessThanOrEqual(5);
      for (const key of ORDER_KEYS) {
        expect(feature.properties).toHaveProperty(key);
      }
      expect(feature.properties.scheduled_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(feature.properties.month).toBe(feature.properties.scheduled_on.slice(0, 7));
      expect(ALLOWED_ASSET_TYPES.has(feature.properties.asset_type)).toBe(true);
      expect(ALLOWED_ORDER_TYPES.has(feature.properties.order_type)).toBe(true);
      expect(ALLOWED_STATUSES).toContain(feature.properties.status);
      expect(feature.properties.operator).toBe('Cristobal-Eco-Lab');
    }
  });

  test('summary totals and breakdowns agree with the feature collections', async ({ request }) => {
    const [summary, councils, sightings, orders] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary'),
      fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson'),
      fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson'),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson'),
    ]);

    expect(summary.sample_data).toBe(true);
    expect(summary.totals.orders).toBe(orders.features.length);
    expect(summary.totals.sightings).toBe(sightings.features.length);

    const openOrders = orders.features.filter(
      (f) => f.properties.status === 'planned' || f.properties.status === 'in_progress',
    ).length;
    expect(summary.totals.open_orders).toBe(openOrders);

    const distinctSites = new Set(
      orders.features.map((f) => `${f.properties.lga_code}:${f.properties.site_name}`),
    ).size;
    expect(summary.totals.sites).toBe(distinctSites);

    // by_status always lists all four statuses and sums to total orders
    const statusNames = summary.by_status.map((s) => s.status);
    for (const status of ALLOWED_STATUSES) {
      expect(statusNames).toContain(status);
    }
    expect(summary.by_status.length).toBe(4);
    const statusOrderSum = summary.by_status.reduce((sum, row) => sum + row.orders, 0);
    expect(statusOrderSum).toBe(summary.totals.orders);

    // by_month lists only months with data and sums to totals
    for (const row of summary.by_month) {
      expect(row.month).toMatch(/^\d{4}-\d{2}$/);
      expect(row.orders + row.sightings).toBeGreaterThan(0);
    }
    expect(summary.by_month.reduce((s, r) => s + r.orders, 0)).toBe(summary.totals.orders);
    expect(summary.by_month.reduce((s, r) => s + r.sightings, 0)).toBe(summary.totals.sightings);

    // by_species sighting counts sum to total sightings; multi-species orders count once per species
    const speciesSightingSum = summary.by_species.reduce((s, r) => s + r.sightings, 0);
    expect(speciesSightingSum).toBe(summary.totals.sightings);

    // by_council agrees with councils_geojson and gap formula
    expect(summary.by_council.length).toBe(councils.features.length);
    for (const row of summary.by_council) {
      const feature = councils.features.find((f) => f.properties.lga_code === row.lga_code);
      expect(feature).toBeDefined();
      expect(feature!.properties).toEqual(row);
      const expectedGap = computeGap(
        row.sightings,
        summary.totals.sightings,
        row.orders,
        summary.totals.orders,
      );
      if (expectedGap === null) {
        expect(row.gap).toBeNull();
      } else {
        expect(row.gap).toBeCloseTo(expectedGap, 1);
      }
    }
  });
});

test.describe('API filters and invalid input', () => {
  test('p_from and p_to filter inclusively on observed_on and scheduled_on', async ({ request }) => {
    const sightings = await fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(
      request,
      'sightings_geojson',
    );
    const orders = await fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(
      request,
      'work_orders_geojson',
    );

    const allDates = [
      ...sightings.features.map((f) => f.properties.observed_on),
      ...orders.features.map((f) => f.properties.scheduled_on),
    ].sort();
    expect(allDates.length).toBeGreaterThan(2);

    const pFrom = allDates[Math.floor(allDates.length * 0.25)];
    const pTo = allDates[Math.floor(allDates.length * 0.75)];

    const [filteredSummary, filteredSightings, filteredOrders] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary', { p_from: pFrom, p_to: pTo }),
      fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson', {
        p_from: pFrom,
        p_to: pTo,
      }),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson', {
        p_from: pFrom,
        p_to: pTo,
      }),
    ]);

    for (const f of filteredSightings.features) {
      expect(f.properties.observed_on >= pFrom).toBe(true);
      expect(f.properties.observed_on <= pTo).toBe(true);
    }
    for (const f of filteredOrders.features) {
      expect(f.properties.scheduled_on >= pFrom).toBe(true);
      expect(f.properties.scheduled_on <= pTo).toBe(true);
    }
    expect(filteredSummary.totals.sightings).toBe(filteredSightings.features.length);
    expect(filteredSummary.totals.orders).toBe(filteredOrders.features.length);
  });

  test('p_species filters sightings and orders targeting that species', async ({ request }) => {
    const baseline = await fetchGatewayJson<SummaryResponse>(request, 'summary');
    const chosen = baseline.by_species.find((s) => s.sightings > 0 || s.orders > 0);
    expect(chosen).toBeDefined();

    const [summary, sightings, orders] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary', { p_species: chosen!.species_code }),
      fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson', {
        p_species: chosen!.species_code,
      }),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson', {
        p_species: chosen!.species_code,
      }),
    ]);

    expect(summary.totals.sightings).toBe(chosen!.sightings);
    expect(summary.totals.orders).toBe(chosen!.orders);
    expect(sightings.features.length).toBe(chosen!.sightings);
    expect(orders.features.length).toBe(chosen!.orders);

    for (const f of sightings.features) {
      expect(f.properties.species_code).toBe(chosen!.species_code);
    }
    for (const f of orders.features) {
      expect(f.properties.species).toContain(chosen!.common_name);
    }
  });

  test('p_council returns only that council while gap still uses all councils', async ({ request }) => {
    const baseline = await fetchGatewayJson<SummaryResponse>(request, 'summary');
    const chosen = baseline.by_council[0];
    expect(chosen).toBeDefined();

    const [summary, councils, sightings, orders] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary', { p_council: chosen.lga_code }),
      fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson', {
        p_council: chosen.lga_code,
      }),
      fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson', {
        p_council: chosen.lga_code,
      }),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson', {
        p_council: chosen.lga_code,
      }),
    ]);

    expect(councils.features.length).toBe(1);
    expect(councils.features[0].properties.lga_code).toBe(chosen.lga_code);
    expect(councils.features[0].properties.gap).toBe(chosen.gap);
    expect(summary.by_council.length).toBe(1);
    expect(summary.totals.orders).toBe(chosen.orders);
    expect(summary.totals.open_orders).toBe(chosen.open_orders);
    expect(summary.totals.sites).toBe(chosen.sites);
    expect(summary.totals.sightings).toBe(chosen.sightings);
    expect(sightings.features.length).toBe(chosen.sightings);
    expect(orders.features.length).toBe(chosen.orders);
  });

  test('unknown species and unknown council return empty results and zero totals', async ({ request }) => {
    const [spSummary, spCouncils] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary', { p_species: 'does-not-exist' }),
      fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson', {
        p_species: 'does-not-exist',
      }),
    ]);
    expect(spSummary.totals).toEqual({ orders: 0, open_orders: 0, sites: 0, sightings: 0 });
    for (const f of spCouncils.features) {
      expect(f.properties.gap).toBeNull();
      expect(f.properties.orders).toBe(0);
      expect(f.properties.sightings).toBe(0);
    }

    const [cSummary, cCouncils] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary', { p_council: 'does-not-exist' }),
      fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson', {
        p_council: 'does-not-exist',
      }),
    ]);
    expect(cSummary.totals).toEqual({ orders: 0, open_orders: 0, sites: 0, sightings: 0 });
    expect(cCouncils.features).toEqual([]);
  });

  test('invalid dates return HTTP 400 on every function', async ({ request }) => {
    const fns = ['councils_geojson', 'sightings_geojson', 'work_orders_geojson', 'summary'];
    const invalidCases: Array<Record<string, string>> = [
      { p_from: 'not-a-date' },
      { p_to: '2026-13-01' },
      { p_from: '2026-02-30' },
    ];
    for (const fn of fns) {
      for (const params of invalidCases) {
        const qs = new URLSearchParams(params).toString();
        const res = await request.get(`${getBaseUrl()}/api/rpc/${fn}?${qs}`);
        expect(res.status(), `${fn}?${qs}`).toBe(400);
      }
    }
  });
});

test.describe('Token enforcement on /rpc/', () => {
  const tokens = resolveTokens();
  const apiUrl = getApiUrl();

  test('missing token returns 401', async ({ request }) => {
    const res = await request.get(`${apiUrl}/rpc/summary`);
    expect(res.status()).toBe(401);
  });

  test('expired token returns 401', async ({ request }) => {
    test.skip(!tokens.expired, 'TENGU_EXPIRED_TOKEN not set');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${tokens.expired}` },
    });
    expect(res.status()).toBe(401);
  });

  test('wrongly signed token returns 401', async ({ request }) => {
    const badToken =
      tokens.wrongSignature ??
      (() => {
        if (!tokens.partner) return undefined;
        const parts = tokens.partner.split('.');
        if (parts.length !== 3) return undefined;
        const flipped = parts[2].slice(0, -1) + (parts[2].endsWith('A') ? 'B' : 'A');
        return `${parts[0]}.${parts[1]}.${flipped}`;
      })();
    test.skip(!badToken, 'No partner or mock token available to tamper signature');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${badToken}` },
    });
    expect(res.status()).toBe(401);
  });

  test('cancelled token returns 403', async ({ request }) => {
    test.skip(!tokens.cancelled, 'TENGU_CANCELLED_TOKEN not set');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${tokens.cancelled}` },
    });
    expect(res.status()).toBe(403);
  });

  test('unknown jti returns 403', async ({ request }) => {
    test.skip(!tokens.unknownJti, 'Unknown jti case requires mock token signing key');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${tokens.unknownJti}` },
    });
    expect(res.status()).toBe(403);
  });

  test('role mismatch returns 403', async ({ request }) => {
    test.skip(!tokens.wrongRole, 'Role mismatch case requires mock token signing key');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${tokens.wrongRole}` },
    });
    expect(res.status()).toBe(403);
  });

  test('valid partner token can call all four read-only functions', async ({ request }) => {
    test.skip(!tokens.partner, 'TENGU_PARTNER_TOKEN not set');
    const fns = ['councils_geojson', 'sightings_geojson', 'work_orders_geojson', 'summary'];
    for (const fn of fns) {
      const res = await request.get(`${apiUrl}/rpc/${fn}`, {
        headers: { Authorization: `Bearer ${tokens.partner}` },
      });
      expect(res.status(), fn).toBe(200);
    }
  });

  test('writes and direct table access are refused with 4xx', async ({ request }) => {
    test.skip(!tokens.partner, 'TENGU_PARTNER_TOKEN not set');
    const headers = { Authorization: `Bearer ${tokens.partner}` };

    const writeMethods = [
      request.post(`${apiUrl}/rpc/summary`, { headers, data: {} }),
      request.put(`${apiUrl}/rpc/summary`, { headers, data: {} }),
      request.patch(`${apiUrl}/rpc/summary`, { headers, data: {} }),
      request.delete(`${apiUrl}/rpc/summary`, { headers }),
    ];
    for (const promise of writeMethods) {
      const res = await promise;
      expect(res.status()).toBeGreaterThanOrEqual(400);
      expect(res.status()).toBeLessThan(500);
    }

    for (const table of ['lga', 'species', 'sighting', 'site', 'work_order', 'partner_token']) {
      const res = await request.get(`${apiUrl}/${table}`, { headers });
      expect(res.status(), `table /${table}`).toBeGreaterThanOrEqual(400);
      expect(res.status(), `table /${table}`).toBeLessThan(500);
    }
  });
});

test.describe('Browser token leakage check', () => {
  test('page markup, storage and network traffic never contain a token', async ({ page }) => {
    const tokens = resolveTokens();
    const knownSecrets = [tokens.partner, tokens.expired, tokens.cancelled].filter(
      (value): value is string => Boolean(value),
    );

    const inspected: string[] = [];

    page.on('request', (req) => {
      inspected.push(req.url());
      for (const [k, v] of Object.entries(req.headers())) {
        if (k.toLowerCase() === 'authorization') {
          inspected.push(`REQ-HEADER:${k}:${v}`);
        }
      }
    });

    page.on('response', async (res) => {
      for (const [k, v] of Object.entries(res.headers())) {
        if (k.toLowerCase() === 'authorization' || k.toLowerCase() === 'set-cookie') {
          inspected.push(`RES-HEADER:${k}:${v}`);
        }
      }
      const contentType = res.headers()['content-type'] ?? '';
      if (contentType.includes('json') || contentType.includes('html') || contentType.includes('javascript')) {
        try {
          inspected.push(await res.text());
        } catch {
          // Ignore bodies that cannot be read after navigation.
        }
      }
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const pageState = await page.evaluate(() => ({
      html: document.documentElement.outerHTML,
      cookie: document.cookie,
      local: JSON.stringify(localStorage),
      session: JSON.stringify(sessionStorage),
    }));

    inspected.push(pageState.html, pageState.cookie, pageState.local, pageState.session);

    for (const chunk of inspected) {
      expect(chunk).not.toMatch(JWT_PATTERN);
      expect(chunk).not.toMatch(/authorization:\s*bearer\s+/i);
      for (const secret of knownSecrets) {
        expect(chunk).not.toContain(secret);
      }
    }
  });
});
