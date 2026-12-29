// Invented fixture data for the Tengu mock server.
// Default mode serves 4 councils, 3 species, 6 sites, 12 orders, and 20 sightings.
// When MOCK_LARGE=1, serves 4 councils, 10 species, 60 sites, 1,200 orders, and 5,000 sightings
// (500 sightings per species, within the 600-record contract sampling limit).
// No real client, council, water authority, contractor, observer, or email is used.

export const OPERATOR = 'Cristobal-Eco-Lab';

export const STATUSES = ['planned', 'in_progress', 'completed', 'cancelled'];
export const OPEN_STATUSES = new Set(['planned', 'in_progress']);

const ASSET_TYPES = [
  'waterway',
  'wetland',
  'drain',
  'retarding_basin',
  'treatment_plant',
  'pump_station',
];
const ORDER_TYPES = ['planned_maintenance', 'reactive'];
const TASK_TYPES = [
  'spray',
  'cut_and_paint',
  'hand_removal',
  'slashing',
  'planting',
  'litter_removal',
];
const LICENCES = ['CC-BY', 'CC0'];
const PROVIDERS = ['Sample Survey A', 'Sample Survey B', 'Sample Survey C'];

const COUNCIL_BOXES = {
  '90001': { minLon: 144.81, maxLon: 144.97, minLat: -37.81, maxLat: -37.66 },
  '90002': { minLon: 145.01, maxLon: 145.17, minLat: -37.81, maxLat: -37.66 },
  '90003': { minLon: 144.81, maxLon: 144.97, minLat: -38.0, maxLat: -37.85 },
  '90004': { minLon: 145.01, maxLon: 145.17, minLat: -38.0, maxLat: -37.85 },
};

export const councils = [
  {
    lga_code: '90001',
    lga_name: 'Wattle Ridge',
    geom: {
      type: 'MultiPolygon',
      coordinates: [[[[144.8, -37.65], [144.98, -37.65], [144.98, -37.82], [144.8, -37.82], [144.8, -37.65]]]],
    },
  },
  {
    lga_code: '90002',
    lga_name: 'Saltbush Plains',
    geom: {
      type: 'MultiPolygon',
      coordinates: [[[[145.0, -37.65], [145.18, -37.65], [145.18, -37.82], [145.0, -37.82], [145.0, -37.65]]]],
    },
  },
  {
    lga_code: '90003',
    lga_name: 'Tallow Creek',
    geom: {
      type: 'MultiPolygon',
      coordinates: [[[[144.8, -37.84], [144.98, -37.84], [144.98, -38.01], [144.8, -38.01], [144.8, -37.84]]]],
    },
  },
  {
    lga_code: '90004',
    lga_name: 'Redgum Shire',
    geom: {
      type: 'MultiPolygon',
      coordinates: [[[[145.0, -37.84], [145.18, -37.84], [145.18, -38.01], [145.0, -38.01], [145.0, -37.84]]]],
    },
  },
];

const SMALL_SPECIES = [
  {
    species_code: 'african-boxthorn',
    common_name: 'African boxthorn',
    botanical_name: 'Lycium ferocissimum',
    weed_status: 'Regionally controlled',
    source: 'sample',
  },
  {
    species_code: 'blackberry',
    common_name: 'Blackberry',
    botanical_name: 'Rubus fruticosus agg.',
    weed_status: 'Regionally controlled',
    source: 'sample',
  },
  {
    species_code: 'willow',
    common_name: 'Willow',
    botanical_name: 'Salix spp.',
    weed_status: 'Restricted',
    source: 'sample',
  },
];

const ALL_SPECIES = [
  { species_code: 'african-boxthorn', common_name: 'African boxthorn', botanical_name: 'Lycium ferocissimum', weed_status: 'Regionally controlled', source: 'sample' },
  { species_code: 'artichoke-thistle', common_name: 'Artichoke thistle', botanical_name: 'Cynara cardunculus', weed_status: 'Regionally controlled', source: 'sample' },
  { species_code: 'blackberry', common_name: 'Blackberry', botanical_name: 'Rubus fruticosus agg.', weed_status: 'Regionally controlled', source: 'sample' },
  { species_code: 'chilean-needle-grass', common_name: 'Chilean needle grass', botanical_name: 'Nassella neesiana', weed_status: 'Restricted', source: 'sample' },
  { species_code: 'desert-ash', common_name: 'Desert ash', botanical_name: 'Fraxinus angustifolia', weed_status: null, source: 'sample' },
  { species_code: 'kikuyu', common_name: 'Kikuyu', botanical_name: 'Cenchrus clandestinus', weed_status: null, source: 'sample' },
  { species_code: 'prickly-pear', common_name: 'Prickly pear', botanical_name: 'Opuntia spp.', weed_status: 'Restricted', source: 'sample' },
  { species_code: 'serrated-tussock', common_name: 'Serrated tussock', botanical_name: 'Nassella trichotoma', weed_status: 'Regionally controlled', source: 'sample' },
  { species_code: 'spear-thistle', common_name: 'Spear thistle', botanical_name: 'Cirsium vulgare', weed_status: 'Regionally controlled', source: 'sample' },
  { species_code: 'willow', common_name: 'Willow', botanical_name: 'Salix spp.', weed_status: 'Restricted', source: 'sample' },
];

const SMALL_SITES = [
  { site_id: 'SITE-01', site_name: 'North Ridge Drain', asset_type: 'drain', lga_code: '90001', lon: 144.89, lat: -37.735 },
  { site_id: 'SITE-02', site_name: 'Saltbush Wetland', asset_type: 'wetland', lga_code: '90002', lon: 145.055, lat: -37.72 },
  { site_id: 'SITE-03', site_name: 'Plains Retarding Basin', asset_type: 'retarding_basin', lga_code: '90002', lon: 145.125, lat: -37.765 },
  { site_id: 'SITE-04', site_name: 'Tallow Waterway Reach', asset_type: 'waterway', lga_code: '90003', lon: 144.87, lat: -37.91 },
  { site_id: 'SITE-05', site_name: 'Tallow Pump Station', asset_type: 'pump_station', lga_code: '90003', lon: 144.93, lat: -37.96 },
  { site_id: 'SITE-06', site_name: 'Redgum Treatment Plant', asset_type: 'treatment_plant', lga_code: '90004', lon: 145.095, lat: -37.925 },
];

// 12 invented work orders.
// Counts by council: 90001 -> 1, 90002 -> 3, 90003 -> 4, 90004 -> 4 (total 12).
const SMALL_WORK_ORDERS = [
  {
    order_id: 'WO-001',
    site_id: 'SITE-01',
    operator: OPERATOR,
    order_type: 'reactive',
    scheduled_on: '2026-08-12',
    status: 'planned',
    description: 'Spot control along upper drain embankment.',
    species_codes: ['blackberry'],
    tasks: [{ task_no: 1, task_type: 'spray', active_ingredient: 'Example herbicide A' }],
  },
  {
    order_id: 'WO-002',
    site_id: 'SITE-02',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-07-18',
    status: 'completed',
    description: 'Quarterly wetland margin weed control.',
    species_codes: ['willow'],
    tasks: [{ task_no: 1, task_type: 'cut_and_paint', active_ingredient: 'Example herbicide B' }],
  },
  {
    order_id: 'WO-003',
    site_id: 'SITE-02',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-09-05',
    status: 'in_progress',
    description: 'Manual removal of regenerating seedlings.',
    species_codes: ['blackberry', 'willow'],
    tasks: [{ task_no: 1, task_type: 'hand_removal', active_ingredient: null }],
  },
  {
    order_id: 'WO-004',
    site_id: 'SITE-03',
    operator: OPERATOR,
    order_type: 'reactive',
    scheduled_on: '2026-10-04',
    status: 'planned',
    description: 'Follow-up slashing around basin spillway.',
    species_codes: ['african-boxthorn'],
    tasks: [{ task_no: 1, task_type: 'slashing', active_ingredient: null }],
  },
  {
    order_id: 'WO-005',
    site_id: 'SITE-04',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-07-24',
    status: 'completed',
    description: 'Riparian woody weed removal on west bank.',
    species_codes: ['willow'],
    tasks: [{ task_no: 1, task_type: 'cut_and_paint', active_ingredient: 'Example herbicide B' }],
  },
  {
    order_id: 'WO-006',
    site_id: 'SITE-04',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-08-29',
    status: 'in_progress',
    description: 'Replanting native sedges after weed removal.',
    species_codes: ['blackberry'],
    tasks: [
      { task_no: 1, task_type: 'hand_removal', active_ingredient: null },
      { task_no: 2, task_type: 'planting', active_ingredient: null },
    ],
  },
  {
    order_id: 'WO-007',
    site_id: 'SITE-05',
    operator: OPERATOR,
    order_type: 'reactive',
    scheduled_on: '2026-09-14',
    status: 'cancelled',
    description: 'Access deferred pending maintenance inspection.',
    species_codes: ['african-boxthorn'],
    tasks: [{ task_no: 1, task_type: 'litter_removal', active_ingredient: null }],
  },
  {
    order_id: 'WO-008',
    site_id: 'SITE-05',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-10-11',
    status: 'planned',
    description: 'Perimeter scrub treatment and debris clearing.',
    species_codes: ['blackberry', 'african-boxthorn'],
    tasks: [
      { task_no: 1, task_type: 'spray', active_ingredient: 'Example herbicide A' },
      { task_no: 2, task_type: 'litter_removal', active_ingredient: null },
    ],
  },
  {
    order_id: 'WO-009',
    site_id: 'SITE-06',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-07-09',
    status: 'completed',
    description: 'Routine buffer strip treatment.',
    species_codes: ['african-boxthorn'],
    tasks: [{ task_no: 1, task_type: 'cut_and_paint', active_ingredient: 'Example herbicide B' }],
  },
  {
    order_id: 'WO-010',
    site_id: 'SITE-06',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-08-19',
    status: 'completed',
    description: 'East bank cane control before spring growth.',
    species_codes: ['blackberry'],
    tasks: [{ task_no: 1, task_type: 'spray', active_ingredient: 'Example herbicide A' }],
  },
  {
    order_id: 'WO-011',
    site_id: 'SITE-06',
    operator: OPERATOR,
    order_type: 'reactive',
    scheduled_on: '2026-09-26',
    status: 'in_progress',
    description: 'Priority removal near stormwater outlet.',
    species_codes: ['willow'],
    tasks: [{ task_no: 1, task_type: 'cut_and_paint', active_ingredient: 'Example herbicide B' }],
  },
  {
    order_id: 'WO-012',
    site_id: 'SITE-06',
    operator: OPERATOR,
    order_type: 'planned_maintenance',
    scheduled_on: '2026-10-19',
    status: 'planned',
    description: 'Follow-up inspection and planting.',
    species_codes: ['blackberry', 'willow'],
    tasks: [{ task_no: 1, task_type: 'planting', active_ingredient: null }],
  },
];

// 20 invented sightings.
// Counts by council: 90001 -> 9 (45%), 90002 -> 5 (25%), 90003 -> 4 (20%), 90004 -> 2 (10%).
// Together with orders (1, 3, 4, 4), Wattle Ridge (90001) has the highest gap (+36.7 pp).
const SMALL_SIGHTINGS = [
  { sighting_id: 'S-001', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-07-04', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-001', lon: 144.8321, lat: -37.6812 },
  { sighting_id: 'S-002', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-07-15', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-002', lon: 144.8543, lat: -37.7024 },
  { sighting_id: 'S-003', species_code: 'african-boxthorn', lga_code: '90001', observed_on: '2026-08-03', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-003', lon: 144.9125, lat: -37.6941 },
  { sighting_id: 'S-004', species_code: 'african-boxthorn', lga_code: '90001', observed_on: '2026-08-18', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-004', lon: 144.9412, lat: -37.7115 },
  { sighting_id: 'S-005', species_code: 'willow', lga_code: '90001', observed_on: '2026-08-25', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-005', lon: 144.8712, lat: -37.7568 },
  { sighting_id: 'S-006', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-09-02', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-006', lon: 144.9531, lat: -37.7811 },
  { sighting_id: 'S-007', species_code: 'willow', lga_code: '90001', observed_on: '2026-09-19', provider: 'Sample Survey A', licence: 'CC0', source_url: 'https://example.org/sightings/S-007', lon: 144.8445, lat: -37.7905 },
  { sighting_id: 'S-008', species_code: 'african-boxthorn', lga_code: '90001', observed_on: '2026-10-01', provider: 'Sample Survey B', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-008', lon: 144.9204, lat: -37.7982 },
  { sighting_id: 'S-009', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-10-14', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-009', lon: 144.8955, lat: -37.6743 },

  { sighting_id: 'S-010', species_code: 'willow', lga_code: '90002', observed_on: '2026-07-11', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-010', lon: 145.0322, lat: -37.6904 },
  { sighting_id: 'S-011', species_code: 'african-boxthorn', lga_code: '90002', observed_on: '2026-08-08', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-011', lon: 145.0844, lat: -37.7102 },
  { sighting_id: 'S-012', species_code: 'blackberry', lga_code: '90002', observed_on: '2026-09-09', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-012', lon: 145.1401, lat: -37.6855 },
  { sighting_id: 'S-013', species_code: 'willow', lga_code: '90002', observed_on: '2026-09-23', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-013', lon: 145.1012, lat: -37.7913 },
  { sighting_id: 'S-014', species_code: 'african-boxthorn', lga_code: '90002', observed_on: '2026-10-08', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-014', lon: 145.1583, lat: -37.7429 },

  { sighting_id: 'S-015', species_code: 'willow', lga_code: '90003', observed_on: '2026-07-21', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-015', lon: 144.8351, lat: -37.8752 },
  { sighting_id: 'S-016', species_code: 'blackberry', lga_code: '90003', observed_on: '2026-08-14', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-016', lon: 144.9114, lat: -37.8936 },
  { sighting_id: 'S-017', species_code: 'african-boxthorn', lga_code: '90003', observed_on: '2026-09-12', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-017', lon: 144.8628, lat: -37.9711 },
  { sighting_id: 'S-018', species_code: 'blackberry', lga_code: '90003', observed_on: '2026-10-06', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-018', lon: 144.9502, lat: -37.9422 },

  { sighting_id: 'S-019', species_code: 'willow', lga_code: '90004', observed_on: '2026-08-22', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-019', lon: 145.0419, lat: -37.8825 },
  { sighting_id: 'S-020', species_code: 'african-boxthorn', lga_code: '90004', observed_on: '2026-09-29', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-020', lon: 145.1487, lat: -37.9684 },
];

// Deterministic PRNG (mulberry32) so MOCK_LARGE=1 produces stable output across runs.
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function pad(n, width) {
  return String(n).padStart(width, '0');
}

function randomDate(rng, startMs, endMs) {
  const ts = Math.floor(startMs + rng() * (endMs - startMs));
  const dt = new Date(ts);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1, 2)}-${pad(dt.getUTCDate(), 2)}`;
}

function pickWeightedCouncil(rng, thresholds) {
  const r = rng();
  for (const [code, limit] of thresholds) {
    if (r < limit) return code;
  }
  return thresholds[thresholds.length - 1][0];
}

function generateLargeDataset() {
  const rng = createRng(20261004);
  const startMs = Date.UTC(2025, 0, 1);
  const endMs = Date.UTC(2026, 9, 31);

  // 60 sites (15 per council)
  const largeSites = [];
  for (let i = 0; i < 60; i += 1) {
    const council = councils[i % councils.length];
    const box = COUNCIL_BOXES[council.lga_code];
    largeSites.push({
      site_id: `SITE-${pad(i + 1, 3)}`,
      site_name: `${council.lga_name} Asset ${pad(Math.floor(i / councils.length) + 1, 2)}`,
      asset_type: ASSET_TYPES[i % ASSET_TYPES.length],
      lga_code: council.lga_code,
      lon: round5(box.minLon + rng() * (box.maxLon - box.minLon)),
      lat: round5(box.minLat + rng() * (box.maxLat - box.minLat)),
    });
  }

  // Skew orders so 90001 has fewer orders (~10%) than sightings (~42%).
  const orderCouncilWeights = [
    ['90001', 0.1],
    ['90002', 0.35],
    ['90003', 0.65],
    ['90004', 1.0],
  ];
  const sitesByCouncil = new Map(councils.map((c) => [c.lga_code, []]));
  for (const site of largeSites) {
    sitesByCouncil.get(site.lga_code).push(site);
  }

  // 1,200 work orders; about one-third target two species.
  const largeOrders = [];
  for (let i = 0; i < 1200; i += 1) {
    const lgaCode = pickWeightedCouncil(rng, orderCouncilWeights);
    const pool = sitesByCouncil.get(lgaCode);
    const site = pool[Math.floor(rng() * pool.length)];
    const primaryIdx = Math.floor(rng() * ALL_SPECIES.length);
    const speciesCodes = [ALL_SPECIES[primaryIdx].species_code];
    if (i % 3 === 0) {
      const secondaryIdx = (primaryIdx + 1 + Math.floor(rng() * (ALL_SPECIES.length - 1))) % ALL_SPECIES.length;
      speciesCodes.push(ALL_SPECIES[secondaryIdx].species_code);
    }
    const taskCount = i % 4 === 0 ? 2 : 1;
    const tasks = [];
    for (let t = 0; t < taskCount; t += 1) {
      const taskType = TASK_TYPES[(i + t) % TASK_TYPES.length];
      tasks.push({
        task_no: t + 1,
        task_type: taskType,
        active_ingredient: taskType === 'spray' || taskType === 'cut_and_paint' ? 'Example herbicide A' : null,
      });
    }
    largeOrders.push({
      order_id: `WO-${pad(i + 1, 4)}`,
      site_id: site.site_id,
      operator: OPERATOR,
      order_type: ORDER_TYPES[i % ORDER_TYPES.length],
      scheduled_on: randomDate(rng, startMs, endMs),
      status: STATUSES[i % STATUSES.length],
      description: `Synthetic field work order ${i + 1}.`,
      species_codes: speciesCodes,
      tasks,
    });
  }

  // 5,000 sightings: 500 per species (within the 600-record contract limit).
  const sightingCouncilWeights = [
    ['90001', 0.42],
    ['90002', 0.67],
    ['90003', 0.87],
    ['90004', 1.0],
  ];
  const largeSightings = [];
  for (let i = 0; i < 5000; i += 1) {
    const sp = ALL_SPECIES[i % ALL_SPECIES.length];
    const lgaCode = pickWeightedCouncil(rng, sightingCouncilWeights);
    const box = COUNCIL_BOXES[lgaCode];
    const id = `S-${pad(i + 1, 4)}`;
    largeSightings.push({
      sighting_id: id,
      species_code: sp.species_code,
      lga_code: lgaCode,
      observed_on: randomDate(rng, startMs, endMs),
      provider: PROVIDERS[i % PROVIDERS.length],
      licence: LICENCES[i % LICENCES.length],
      source_url: `https://example.org/sightings/${id}`,
      lon: round5(box.minLon + rng() * (box.maxLon - box.minLon)),
      lat: round5(box.minLat + rng() * (box.maxLat - box.minLat)),
    });
  }

  return {
    species: ALL_SPECIES,
    sites: largeSites,
    workOrders: largeOrders,
    sightings: largeSightings,
  };
}

const isLarge = process.env.MOCK_LARGE === '1';
const dataset = isLarge
  ? generateLargeDataset()
  : {
      species: SMALL_SPECIES,
      sites: SMALL_SITES,
      workOrders: SMALL_WORK_ORDERS,
      sightings: SMALL_SIGHTINGS,
    };

export const species = [...dataset.species].sort((a, b) => a.species_code.localeCompare(b.species_code));
// The sample has one client. The mock adds a second, so the client filter has something to leave out.
const CLIENTS = [OPERATOR, 'Second test client'];
export const sites = dataset.sites.map((site, index) => ({ ...site, client_id: CLIENTS[index % 2] }));
export const workOrders = [...dataset.workOrders].sort((a, b) => a.order_id.localeCompare(b.order_id));

// Two logs for each finished order: one on the day, one a day later. Activities follow in turn.
export const ACTIVITIES = [
  'chemical_spray', 'brushcutting', 'hand_weeding', 'cut_and_paint', 'planting', 'litter_removal', 'watering',
];
export const workLogs = workOrders.filter((o) => o.status === 'completed').flatMap((o, i) => [0, 1].map((day) => ({
  log_id: `L-${pad(i * 2 + day + 1, 5)}`,
  order_id: o.order_id,
  worked_on: new Date(Date.parse(o.scheduled_on) + day * 86400000).toISOString().slice(0, 10),
  activity: ACTIVITIES[(i + day) % ACTIVITIES.length],
  people: 2 + (i % 3),
  hours: 6 + (i % 4) * 2.5,
  note: 'Invented log.',
})));
export const sightings = [...dataset.sightings].sort((a, b) => a.sighting_id.localeCompare(b.sighting_id));
