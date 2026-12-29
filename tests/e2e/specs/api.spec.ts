import { expect, test } from '@playwright/test';
import {
  type CouncilProperties,
  fetchGatewayJson,
  fetchGatewayText,
  type GeoJsonFeatureCollection,
  getApiUrl,
  getBaseUrl,
  maxDecimalPlacesInCoords,
  resolveTokens,
  type SightingProperties,
  type SummaryResponse,
  type WorkLogProperties,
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
const ALLOWED_STATUS_SET = new Set(ALLOWED_STATUSES);
const ALLOWED_ORDER_TYPES = new Set(['planned_maintenance', 'reactive']);
const ALLOWED_LICENCES = new Set(['CC-BY', 'CC0']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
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
  const r = Math.round((councilSightings / totalSightings - councilOrders / totalOrders) * 1000) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function shallowCouncilMatch(a: CouncilProperties, b: CouncilProperties): boolean {
  return (
    a.lga_code === b.lga_code &&
    a.lga_name === b.lga_name &&
    a.sightings === b.sightings &&
    a.orders === b.orders &&
    a.open_orders === b.open_orders &&
    a.sites === b.sites &&
    a.gap === b.gap
  );
}

test.describe('API shapes and agreement', () => {
  test('councils_geojson has expected shape, rounded coordinates and stable ordering', async ({ request }) => {
    const firstText = await fetchGatewayText(request, 'councils_geojson');
    const secondText = await fetchGatewayText(request, 'councils_geojson');
    expect(secondText).toBe(firstText);

    const first = JSON.parse(firstText) as GeoJsonFeatureCollection<CouncilProperties>;
    const problems: string[] = [];

    if (first.type !== 'FeatureCollection') {
      problems.push(`expected FeatureCollection, got ${first.type}`);
    }
    if (first.features.length === 0) {
      problems.push('expected at least one council feature');
    }

    for (let i = 0; i < first.features.length; i += 1) {
      const feature = first.features[i];
      if (feature.type !== 'Feature') {
        problems.push(`council[${i}]: expected type Feature, got ${feature.type}`);
      }
      if (feature.geometry.type !== 'MultiPolygon') {
        problems.push(`council[${i}]: expected MultiPolygon, got ${feature.geometry.type}`);
      }
      const maxDecimals = maxDecimalPlacesInCoords(feature.geometry.coordinates);
      if (maxDecimals > 5) {
        problems.push(`council[${i}]: coordinates have ${maxDecimals} decimal places`);
      }
      const props = feature.properties as unknown as Record<string, unknown>;
      for (const key of COUNCIL_KEYS) {
        if (!(key in props)) {
          problems.push(`council[${i}]: missing property ${key}`);
        }
      }
    }

    expect(problems).toEqual([]);
  });

  test('sightings_geojson has expected shape, allowed licences and stable ordering', async ({ request }) => {
    const firstText = await fetchGatewayText(request, 'sightings_geojson');
    const secondText = await fetchGatewayText(request, 'sightings_geojson');
    expect(secondText).toBe(firstText);

    const first = JSON.parse(firstText) as GeoJsonFeatureCollection<SightingProperties>;
    const problems: string[] = [];

    if (first.type !== 'FeatureCollection') {
      problems.push(`expected FeatureCollection, got ${first.type}`);
    }

    for (let i = 0; i < first.features.length; i += 1) {
      const feature = first.features[i];
      if (feature.type !== 'Feature') {
        problems.push(`sighting[${i}]: expected type Feature, got ${feature.type}`);
      }
      if (feature.geometry.type !== 'Point') {
        problems.push(`sighting[${i}]: expected Point, got ${feature.geometry.type}`);
      }
      const maxDecimals = maxDecimalPlacesInCoords(feature.geometry.coordinates);
      if (maxDecimals > 5) {
        problems.push(`sighting[${i}]: coordinates have ${maxDecimals} decimal places`);
      }
      const props = feature.properties as unknown as Record<string, unknown>;
      for (const key of SIGHTING_KEYS) {
        if (!(key in props)) {
          problems.push(`sighting[${i}]: missing property ${key}`);
        }
      }
      if (!DATE_RE.test(feature.properties.observed_on)) {
        problems.push(`sighting[${i}]: invalid observed_on ${feature.properties.observed_on}`);
      }
      if (!ALLOWED_LICENCES.has(feature.properties.licence)) {
        problems.push(`sighting[${i}]: disallowed licence ${feature.properties.licence}`);
      }
    }

    expect(problems).toEqual([]);
  });

  test('work_orders_geojson has expected shape, allowed values and stable ordering', async ({ request }) => {
    const firstText = await fetchGatewayText(request, 'work_orders_geojson');
    const secondText = await fetchGatewayText(request, 'work_orders_geojson');
    expect(secondText).toBe(firstText);

    const first = JSON.parse(firstText) as GeoJsonFeatureCollection<WorkOrderProperties>;
    const problems: string[] = [];

    if (first.type !== 'FeatureCollection') {
      problems.push(`expected FeatureCollection, got ${first.type}`);
    }

    for (let i = 0; i < first.features.length; i += 1) {
      const feature = first.features[i];
      if (feature.type !== 'Feature') {
        problems.push(`order[${i}]: expected type Feature, got ${feature.type}`);
      }
      if (feature.geometry.type !== 'Point') {
        problems.push(`order[${i}]: expected Point, got ${feature.geometry.type}`);
      }
      const maxDecimals = maxDecimalPlacesInCoords(feature.geometry.coordinates);
      if (maxDecimals > 5) {
        problems.push(`order[${i}]: coordinates have ${maxDecimals} decimal places`);
      }
      const props = feature.properties as unknown as Record<string, unknown>;
      for (const key of ORDER_KEYS) {
        if (!(key in props)) {
          problems.push(`order[${i}]: missing property ${key}`);
        }
      }
      if ('active_ingredient' in props) {
        problems.push(`order[${i}]: active_ingredient must not be returned by the API`);
      }
      if (!DATE_RE.test(feature.properties.scheduled_on)) {
        problems.push(`order[${i}]: invalid scheduled_on ${feature.properties.scheduled_on}`);
      }
      if (feature.properties.month !== feature.properties.scheduled_on.slice(0, 7)) {
        problems.push(`order[${i}]: month ${feature.properties.month} does not match scheduled_on ${feature.properties.scheduled_on}`);
      }
      if (!ALLOWED_ASSET_TYPES.has(feature.properties.asset_type)) {
        problems.push(`order[${i}]: invalid asset_type ${feature.properties.asset_type}`);
      }
      if (!ALLOWED_ORDER_TYPES.has(feature.properties.order_type)) {
        problems.push(`order[${i}]: invalid order_type ${feature.properties.order_type}`);
      }
      if (!ALLOWED_STATUS_SET.has(feature.properties.status)) {
        problems.push(`order[${i}]: invalid status ${feature.properties.status}`);
      }
      if (feature.properties.operator !== 'Cristobal-Eco-Lab') {
        problems.push(`order[${i}]: unexpected operator ${feature.properties.operator}`);
      }
    }

    expect(problems).toEqual([]);
  });

  test('summary totals and breakdowns agree with the feature collections', async ({ request }) => {
    const [summary, councils, sightings, orders] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary'),
      fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson'),
      fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson'),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson'),
    ]);

    const problems: string[] = [];

    if (summary.sample_data !== true) {
      problems.push(`sample_data should be true, got ${String(summary.sample_data)}`);
    }
    if (summary.totals.orders !== orders.features.length) {
      problems.push(`totals.orders ${summary.totals.orders} != work_orders_geojson length ${orders.features.length}`);
    }
    if (summary.totals.sightings !== sightings.features.length) {
      problems.push(`totals.sightings ${summary.totals.sightings} != sightings_geojson length ${sightings.features.length}`);
    }

    let openOrders = 0;
    const distinctSites = new Set<string>();
    for (let i = 0; i < orders.features.length; i += 1) {
      const p = orders.features[i].properties;
      if (p.status === 'planned' || p.status === 'in_progress') openOrders += 1;
      distinctSites.add(`${p.lga_code}:${p.site_name}`);
    }
    if (summary.totals.open_orders !== openOrders) {
      problems.push(`totals.open_orders ${summary.totals.open_orders} != computed ${openOrders}`);
    }
    if (summary.totals.sites !== distinctSites.size) {
      problems.push(`totals.sites ${summary.totals.sites} != computed ${distinctSites.size}`);
    }

    // by_status always lists all four statuses and sums to total orders.
    const statusSet = new Set(summary.by_status.map((s) => s.status));
    if (summary.by_status.length !== 4) {
      problems.push(`by_status length ${summary.by_status.length} != 4`);
    }
    for (const status of ALLOWED_STATUSES) {
      if (!statusSet.has(status)) {
        problems.push(`by_status missing status ${status}`);
      }
    }
    const statusOrderSum = summary.by_status.reduce((sum, row) => sum + row.orders, 0);
    if (statusOrderSum !== summary.totals.orders) {
      problems.push(`by_status order sum ${statusOrderSum} != totals.orders ${summary.totals.orders}`);
    }

    // by_month lists only months with data and sums to totals.
    let monthOrders = 0;
    let monthSightings = 0;
    for (let i = 0; i < summary.by_month.length; i += 1) {
      const row = summary.by_month[i];
      if (!MONTH_RE.test(row.month)) {
        problems.push(`by_month[${i}]: invalid month ${row.month}`);
      }
      if (row.orders + row.sightings <= 0) {
        problems.push(`by_month[${i}]: empty row for ${row.month}`);
      }
      monthOrders += row.orders;
      monthSightings += row.sightings;
    }
    if (monthOrders !== summary.totals.orders) {
      problems.push(`by_month order sum ${monthOrders} != totals.orders ${summary.totals.orders}`);
    }
    if (monthSightings !== summary.totals.sightings) {
      problems.push(`by_month sighting sum ${monthSightings} != totals.sightings ${summary.totals.sightings}`);
    }

    // by_species lists only rows with data, and sighting counts sum to total sightings.
    let speciesSightingSum = 0;
    for (let i = 0; i < summary.by_species.length; i += 1) {
      const row = summary.by_species[i];
      if (row.orders + row.sightings <= 0) {
        problems.push(`by_species[${i}]: empty row for ${row.species_code}`);
      }
      speciesSightingSum += row.sightings;
    }
    if (speciesSightingSum !== summary.totals.sightings) {
      problems.push(`by_species sighting sum ${speciesSightingSum} != totals.sightings ${summary.totals.sightings}`);
    }

    // by_council agrees with councils_geojson and gap formula.
    const councilMap = new Map(councils.features.map((f) => [f.properties.lga_code, f.properties]));
    if (summary.by_council.length !== councils.features.length) {
      problems.push(`by_council length ${summary.by_council.length} != councils_geojson length ${councils.features.length}`);
    }
    for (let i = 0; i < summary.by_council.length; i += 1) {
      const row = summary.by_council[i];
      const featureProps = councilMap.get(row.lga_code);
      if (!featureProps) {
        problems.push(`by_council[${i}]: missing matching council feature ${row.lga_code}`);
        continue;
      }
      if (!shallowCouncilMatch(featureProps, row)) {
        problems.push(`by_council[${i}]: mismatch with councils_geojson for ${row.lga_code}`);
      }
      const expectedGap = computeGap(
        row.sightings,
        summary.totals.sightings,
        row.orders,
        summary.totals.orders,
      );
      if (expectedGap === null) {
        if (row.gap !== null) {
          problems.push(`by_council[${i}]: expected gap null for ${row.lga_code}, got ${row.gap}`);
        }
      } else if (row.gap === null || Math.abs(row.gap - expectedGap) > 0.11) {
        problems.push(`by_council[${i}]: gap mismatch for ${row.lga_code} (got ${row.gap}, expected ${expectedGap})`);
      }
    }

    expect(problems).toEqual([]);
  });
});

test.describe('API filters and invalid input', () => {
  test('p_from and p_to filter inclusively on observed_on and scheduled_on', async ({ request }) => {
    const [sightings, orders] = await Promise.all([
      fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson'),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson'),
    ]);

    const allDates: string[] = [];
    for (let i = 0; i < sightings.features.length; i += 1) {
      allDates.push(sightings.features[i].properties.observed_on);
    }
    for (let i = 0; i < orders.features.length; i += 1) {
      allDates.push(orders.features[i].properties.scheduled_on);
    }
    allDates.sort();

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

    const problems: string[] = [];
    if (allDates.length <= 2) {
      problems.push(`expected more than 2 dates, got ${allDates.length}`);
    }
    for (let i = 0; i < filteredSightings.features.length; i += 1) {
      const d = filteredSightings.features[i].properties.observed_on;
      if (d < pFrom || d > pTo) {
        problems.push(`sighting[${i}]: observed_on ${d} outside ${pFrom}..${pTo}`);
      }
    }
    for (let i = 0; i < filteredOrders.features.length; i += 1) {
      const d = filteredOrders.features[i].properties.scheduled_on;
      if (d < pFrom || d > pTo) {
        problems.push(`order[${i}]: scheduled_on ${d} outside ${pFrom}..${pTo}`);
      }
    }
    if (filteredSummary.totals.sightings !== filteredSightings.features.length) {
      problems.push(`totals.sightings ${filteredSummary.totals.sightings} != filtered list ${filteredSightings.features.length}`);
    }
    if (filteredSummary.totals.orders !== filteredOrders.features.length) {
      problems.push(`totals.orders ${filteredSummary.totals.orders} != filtered list ${filteredOrders.features.length}`);
    }

    expect(problems).toEqual([]);
  });

  test('p_species filters sightings, orders and by_species to that species only', async ({ request }) => {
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

    const problems: string[] = [];
    if (summary.totals.sightings !== chosen!.sightings) {
      problems.push(`totals.sightings ${summary.totals.sightings} != ${chosen!.sightings}`);
    }
    if (summary.totals.orders !== chosen!.orders) {
      problems.push(`totals.orders ${summary.totals.orders} != ${chosen!.orders}`);
    }
    if (sightings.features.length !== chosen!.sightings) {
      problems.push(`sightings length ${sightings.features.length} != ${chosen!.sightings}`);
    }
    if (orders.features.length !== chosen!.orders) {
      problems.push(`orders length ${orders.features.length} != ${chosen!.orders}`);
    }
    // Contract: with p_species, by_species lists only that species even when matching orders target others.
    if (summary.by_species.length !== 1 || summary.by_species[0].species_code !== chosen!.species_code) {
      problems.push(`by_species should contain only ${chosen!.species_code}, got ${summary.by_species.map((s) => s.species_code).join(', ')}`);
    }
    for (let i = 0; i < sightings.features.length; i += 1) {
      if (sightings.features[i].properties.species_code !== chosen!.species_code) {
        problems.push(`sighting[${i}]: unexpected species ${sightings.features[i].properties.species_code}`);
      }
    }
    for (let i = 0; i < orders.features.length; i += 1) {
      if (!orders.features[i].properties.species.includes(chosen!.common_name)) {
        problems.push(`order[${i}]: species "${orders.features[i].properties.species}" missing ${chosen!.common_name}`);
      }
    }

    expect(problems).toEqual([]);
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

    const problems: string[] = [];
    if (councils.features.length !== 1) {
      problems.push(`councils length ${councils.features.length} != 1`);
    } else {
      const c = councils.features[0].properties;
      if (c.lga_code !== chosen.lga_code) problems.push(`council code ${c.lga_code} != ${chosen.lga_code}`);
      if (c.gap !== chosen.gap) problems.push(`gap ${c.gap} != baseline ${chosen.gap}`);
    }
    if (summary.by_council.length !== 1) problems.push(`by_council length ${summary.by_council.length} != 1`);
    if (summary.totals.orders !== chosen.orders) problems.push(`totals.orders ${summary.totals.orders} != ${chosen.orders}`);
    if (summary.totals.open_orders !== chosen.open_orders) problems.push(`totals.open_orders ${summary.totals.open_orders} != ${chosen.open_orders}`);
    if (summary.totals.sites !== chosen.sites) problems.push(`totals.sites ${summary.totals.sites} != ${chosen.sites}`);
    if (summary.totals.sightings !== chosen.sightings) problems.push(`totals.sightings ${summary.totals.sightings} != ${chosen.sightings}`);
    if (sightings.features.length !== chosen.sightings) problems.push(`sightings length ${sightings.features.length} != ${chosen.sightings}`);
    if (orders.features.length !== chosen.orders) problems.push(`orders length ${orders.features.length} != ${chosen.orders}`);

    expect(problems).toEqual([]);
  });

  test('unknown species and unknown council return empty lists (councils included) and zero totals', async ({
    request,
  }) => {
    const [spSummary, spCouncils, spSightings, spOrders, cSummary, cCouncils, cSightings, cOrders] =
      await Promise.all([
        fetchGatewayJson<SummaryResponse>(request, 'summary', { p_species: 'does-not-exist' }),
        fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson', {
          p_species: 'does-not-exist',
        }),
        fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson', {
          p_species: 'does-not-exist',
        }),
        fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson', {
          p_species: 'does-not-exist',
        }),
        fetchGatewayJson<SummaryResponse>(request, 'summary', { p_council: 'does-not-exist' }),
        fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson', {
          p_council: 'does-not-exist',
        }),
        fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson', {
          p_council: 'does-not-exist',
        }),
        fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson', {
          p_council: 'does-not-exist',
        }),
      ]);

    const problems: string[] = [];
    for (const [label, summary, councils, sightings, orders] of [
      ['unknown species', spSummary, spCouncils, spSightings, spOrders],
      ['unknown council', cSummary, cCouncils, cSightings, cOrders],
    ] as const) {
      if (
        summary.totals.orders !== 0 ||
        summary.totals.open_orders !== 0 ||
        summary.totals.sites !== 0 ||
        summary.totals.sightings !== 0
      ) {
        problems.push(`${label}: expected zero totals, got ${JSON.stringify(summary.totals)}`);
      }
      if (councils.features.length !== 0) {
        problems.push(`${label}: expected empty councils_geojson, got ${councils.features.length}`);
      }
      if (summary.by_council.length !== 0) {
        problems.push(`${label}: expected empty by_council, got ${summary.by_council.length}`);
      }
      if (summary.by_month.length !== 0) {
        problems.push(`${label}: expected empty by_month, got ${summary.by_month.length}`);
      }
      if (summary.by_species.length !== 0) {
        problems.push(`${label}: expected empty by_species, got ${summary.by_species.length}`);
      }
      if (summary.by_status.length !== 4 || summary.by_status.some((s) => s.orders !== 0)) {
        problems.push(`${label}: expected four zeroed statuses in by_status`);
      }
      if (sightings.features.length !== 0) {
        problems.push(`${label}: expected empty sightings_geojson, got ${sightings.features.length}`);
      }
      if (orders.features.length !== 0) {
        problems.push(`${label}: expected empty work_orders_geojson, got ${orders.features.length}`);
      }
    }

    expect(problems).toEqual([]);
  });

  test('reversed date range (p_from > p_to) returns empty results and zero totals', async ({ request }) => {
    const params = { p_from: '2026-10-01', p_to: '2026-07-01' };
    const [summary, councils, sightings, orders] = await Promise.all([
      fetchGatewayJson<SummaryResponse>(request, 'summary', params),
      fetchGatewayJson<GeoJsonFeatureCollection<CouncilProperties>>(request, 'councils_geojson', params),
      fetchGatewayJson<GeoJsonFeatureCollection<SightingProperties>>(request, 'sightings_geojson', params),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson', params),
    ]);

    const problems: string[] = [];
    if (
      summary.totals.orders !== 0 ||
      summary.totals.open_orders !== 0 ||
      summary.totals.sites !== 0 ||
      summary.totals.sightings !== 0
    ) {
      problems.push(`expected zero totals, got ${JSON.stringify(summary.totals)}`);
    }
    if (sightings.features.length !== 0) problems.push(`expected 0 sightings, got ${sightings.features.length}`);
    if (orders.features.length !== 0) problems.push(`expected 0 orders, got ${orders.features.length}`);
    if (summary.by_month.length !== 0) problems.push(`expected empty by_month, got ${summary.by_month.length}`);
    if (summary.by_species.length !== 0) problems.push(`expected empty by_species, got ${summary.by_species.length}`);
    if (summary.by_status.length !== 4 || summary.by_status.some((s) => s.orders !== 0)) {
      problems.push('expected four zeroed statuses in by_status');
    }
    for (let i = 0; i < councils.features.length; i += 1) {
      const p = councils.features[i].properties;
      if (p.orders !== 0 || p.open_orders !== 0 || p.sites !== 0 || p.sightings !== 0 || p.gap !== null) {
        problems.push(`council[${i}] ${p.lga_code}: expected zeros and null gap`);
      }
    }

    expect(problems).toEqual([]);
  });

  test('invalid dates return HTTP 400 on every function', async ({ request }) => {
    const fns = ['councils_geojson', 'sightings_geojson', 'work_orders_geojson', 'work_logs_geojson', 'summary'];
    const invalidCases: Array<Record<string, string>> = [
      { p_from: 'not-a-date' },
      { p_to: '2026-13-01' },
      { p_from: '2026-02-30' },
    ];
    const problems: string[] = [];
    for (const fn of fns) {
      for (const params of invalidCases) {
        const qs = new URLSearchParams(params).toString();
        const res = await request.get(`${getBaseUrl()}/api/rpc/${fn}?${qs}`);
        if (res.status() !== 400) {
          problems.push(`${fn}?${qs}: expected 400, got ${res.status()}`);
        }
      }
    }
    expect(problems).toEqual([]);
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
    test.skip(!tokens.wrongSignature, 'TENGU_WRONG_SIGNATURE_TOKEN not set');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${tokens.wrongSignature}` },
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
    test.skip(!tokens.unknownJti, 'TENGU_UNKNOWN_TOKEN not set');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${tokens.unknownJti}` },
    });
    expect(res.status()).toBe(403);
  });

  test('role mismatch returns 403', async ({ request }) => {
    test.skip(!tokens.wrongRole, 'TENGU_WRONG_ROLE_TOKEN not set');
    const res = await request.get(`${apiUrl}/rpc/summary`, {
      headers: { Authorization: `Bearer ${tokens.wrongRole}` },
    });
    expect(res.status()).toBe(403);
  });

  test('valid partner token can call all five read-only functions', async ({ request }) => {
    test.skip(!tokens.partner, 'TENGU_PARTNER_TOKEN not set');
    const fns = ['councils_geojson', 'sightings_geojson', 'work_orders_geojson', 'work_logs_geojson', 'summary'];
    const problems: string[] = [];
    for (const fn of fns) {
      const res = await request.get(`${apiUrl}/rpc/${fn}`, {
        headers: { Authorization: `Bearer ${tokens.partner}` },
      });
      if (res.status() !== 200) {
        problems.push(`${fn}: expected 200, got ${res.status()}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('writes and direct table access are refused with 4xx', async ({ request }) => {
    test.skip(!tokens.partner, 'TENGU_PARTNER_TOKEN not set');
    const headers = { Authorization: `Bearer ${tokens.partner}` };
    const problems: string[] = [];

    const writeChecks: Array<[string, Promise<{ status(): number }>]> = [
      ['POST /rpc/summary', request.post(`${apiUrl}/rpc/summary`, { headers, data: {} })],
      ['PUT /rpc/summary', request.put(`${apiUrl}/rpc/summary`, { headers, data: {} })],
      ['PATCH /rpc/summary', request.patch(`${apiUrl}/rpc/summary`, { headers, data: {} })],
      ['DELETE /rpc/summary', request.delete(`${apiUrl}/rpc/summary`, { headers })],
    ];
    for (const [label, promise] of writeChecks) {
      const res = await promise;
      const status = res.status();
      if (status < 400 || status >= 500) {
        problems.push(`${label}: expected 4xx, got ${status}`);
      }
    }

    for (const table of ['lga', 'species', 'sighting', 'site', 'work_order', 'partner_token']) {
      const res = await request.get(`${apiUrl}/${table}`, { headers });
      const status = res.status();
      if (status < 400 || status >= 500) {
        problems.push(`GET /${table}: expected 4xx, got ${status}`);
      }
    }

    expect(problems).toEqual([]);
  });
});

test.describe('Browser token leakage check', () => {
  test('page markup, storage and network traffic never contain a token', async ({ page }) => {
    const tokens = resolveTokens();
    const knownSecrets = [
      tokens.partner,
      tokens.expired,
      tokens.cancelled,
      tokens.unknownJti,
      tokens.wrongSignature,
      tokens.wrongRole,
    ].filter((value): value is string => Boolean(value));

    const inspected: Array<[string, string]> = [];

    page.on('request', (req) => {
      inspected.push(['request URL', req.url()]);
      for (const [k, v] of Object.entries(req.headers())) {
        if (k.toLowerCase() === 'authorization') {
          inspected.push([`request header ${k}`, v]);
        }
      }
    });

    page.on('response', async (res) => {
      for (const [k, v] of Object.entries(res.headers())) {
        if (k.toLowerCase() === 'authorization' || k.toLowerCase() === 'set-cookie') {
          inspected.push([`response header ${k}`, v]);
        }
      }
      const contentType = res.headers()['content-type'] ?? '';
      if (contentType.includes('json') || contentType.includes('html') || contentType.includes('javascript')) {
        try {
          inspected.push([`response body ${res.url()}`, await res.text()]);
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

    inspected.push(
      ['document HTML', pageState.html],
      ['document.cookie', pageState.cookie],
      ['localStorage', pageState.local],
      ['sessionStorage', pageState.session],
    );

    const problems: string[] = [];
    for (const [label, chunk] of inspected) {
      if (JWT_PATTERN.test(chunk)) {
        problems.push(`${label}: contains JWT-like string`);
      }
      // GeoLibre's own help text shows "Authorization: Bearer ${TOKEN}", so look for a real value.
      if (/authorization:\s*bearer\s+[A-Za-z0-9._~+/-]{16,}/i.test(chunk)) {
        problems.push(`${label}: contains Authorization Bearer header text`);
      }
      for (const secret of knownSecrets) {
        if (chunk.includes(secret)) {
          problems.push(`${label}: contains known token value`);
        }
      }
    }

    expect(problems).toEqual([]);
  });
});

test.describe('Work logs', () => {
  const LOG_KEYS = [
    'activity', 'activity_name', 'asset_type', 'client_id', 'hours', 'lga_code', 'lga_name', 'log_id', 'month', 'note', 'operator',
    'order_id', 'people', 'site_id', 'site_name', 'species', 'worked_on',
  ];

  test('work_logs_geojson has the agreed fields, and belongs to orders that have started', async ({ request }) => {
    const [text, again, orders] = await Promise.all([
      fetchGatewayText(request, 'work_logs_geojson'),
      fetchGatewayText(request, 'work_logs_geojson'),
      fetchGatewayJson<GeoJsonFeatureCollection<WorkOrderProperties>>(request, 'work_orders_geojson'),
    ]);
    expect(again).toBe(text);
    const logs = (JSON.parse(text) as GeoJsonFeatureCollection<WorkLogProperties>).features;
    expect(logs.length).toBeGreaterThan(0);
    const statusOf = new Map(orders.features.map((f) => [f.properties.order_id, f.properties.status]));
    const problems = logs.filter(({ geometry, properties: p }) =>
      Object.keys(p).sort().join() !== LOG_KEYS.join() ||
      maxDecimalPlacesInCoords(geometry.coordinates) > 5 ||
      !['in_progress', 'completed'].includes(statusOf.get(p.order_id) ?? '') ||
      p.operator !== 'Cristobal-Eco-Lab' || p.hours <= 0 || p.month !== p.worked_on.slice(0, 7));
    expect(problems).toEqual([]);
  });

  for (const pick of ['none', 'species', 'council', 'period'] as const) {
    test(`summary.work_logs agrees with the logs (filter: ${pick})`, async ({ request }) => {
      const base = await fetchGatewayJson<SummaryResponse>(request, 'summary');
      const filters = {
        none: {},
        species: { p_species: base.by_species[0].species_code },
        council: { p_council: base.by_council[0].lga_code },
        period: { p_from: '2026-01-01', p_to: '2026-12-31' },
      }[pick];
      const [summary, logs] = await Promise.all([
        fetchGatewayJson<SummaryResponse>(request, 'summary', filters),
        fetchGatewayJson<GeoJsonFeatureCollection<WorkLogProperties>>(request, 'work_logs_geojson', filters),
      ]);
      const hours = (rows: WorkLogProperties[]) => rows.reduce((sum, row) => sum + row.hours, 0);
      const rows = logs.features.map((f) => f.properties);
      expect(summary.work_logs.logs).toBe(rows.length);
      expect(summary.work_logs.hours).toBeCloseTo(hours(rows), 1);
      for (const row of summary.work_logs.by_activity) {
        const same = rows.filter((log) => log.activity === row.activity);
        expect(row.logs).toBe(same.length);
        expect(row.hours).toBeCloseTo(hours(same), 1);
      }
      if (pick === 'period') expect(rows.every((r) => r.worked_on.startsWith('2026'))).toBe(true);
    });
  }
});
