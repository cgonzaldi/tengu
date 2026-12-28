// Invented fixture data for the Tengu mock server.
// All councils, sites, orders, and sightings here are synthetic.
// No real client, council, water authority, contractor, observer, or email is used.

export const OPERATOR = 'Cristobal-Eco-Lab';

export const STATUSES = ['planned', 'in_progress', 'completed', 'cancelled'];
export const OPEN_STATUSES = new Set(['planned', 'in_progress']);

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

export const species = [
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

export const sites = [
  { site_id: 'SITE-01', site_name: 'North Ridge Drain', asset_type: 'drain', lga_code: '90001', lon: 144.89, lat: -37.735 },
  { site_id: 'SITE-02', site_name: 'Saltbush Wetland', asset_type: 'wetland', lga_code: '90002', lon: 145.055, lat: -37.72 },
  { site_id: 'SITE-03', site_name: 'Plains Retarding Basin', asset_type: 'retarding_basin', lga_code: '90002', lon: 145.125, lat: -37.765 },
  { site_id: 'SITE-04', site_name: 'Tallow Waterway Reach', asset_type: 'waterway', lga_code: '90003', lon: 144.87, lat: -37.91 },
  { site_id: 'SITE-05', site_name: 'Tallow Pump Station', asset_type: 'pump_station', lga_code: '90003', lon: 144.93, lat: -37.96 },
  { site_id: 'SITE-06', site_name: 'Redgum Treatment Plant', asset_type: 'treatment_plant', lga_code: '90004', lon: 145.095, lat: -37.925 },
];

// 12 invented work orders.
// Counts by council: 90001 -> 1, 90002 -> 3, 90003 -> 4, 90004 -> 4 (total 12).
export const workOrders = [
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
export const sightings = [
  // Wattle Ridge (90001) — 9 sightings
  { sighting_id: 'S-001', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-07-04', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-001', lon: 144.8321, lat: -37.6812 },
  { sighting_id: 'S-002', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-07-15', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-002', lon: 144.8543, lat: -37.7024 },
  { sighting_id: 'S-003', species_code: 'african-boxthorn', lga_code: '90001', observed_on: '2026-08-03', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-003', lon: 144.9125, lat: -37.6941 },
  { sighting_id: 'S-004', species_code: 'african-boxthorn', lga_code: '90001', observed_on: '2026-08-18', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-004', lon: 144.9412, lat: -37.7115 },
  { sighting_id: 'S-005', species_code: 'willow', lga_code: '90001', observed_on: '2026-08-25', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-005', lon: 144.8712, lat: -37.7568 },
  { sighting_id: 'S-006', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-09-02', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-006', lon: 144.9531, lat: -37.7811 },
  { sighting_id: 'S-007', species_code: 'willow', lga_code: '90001', observed_on: '2026-09-19', provider: 'Sample Survey A', licence: 'CC0', source_url: 'https://example.org/sightings/S-007', lon: 144.8445, lat: -37.7905 },
  { sighting_id: 'S-008', species_code: 'african-boxthorn', lga_code: '90001', observed_on: '2026-10-01', provider: 'Sample Survey B', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-008', lon: 144.9204, lat: -37.7982 },
  { sighting_id: 'S-009', species_code: 'blackberry', lga_code: '90001', observed_on: '2026-10-14', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-009', lon: 144.8955, lat: -37.6743 },

  // Saltbush Plains (90002) — 5 sightings
  { sighting_id: 'S-010', species_code: 'willow', lga_code: '90002', observed_on: '2026-07-11', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-010', lon: 145.0322, lat: -37.6904 },
  { sighting_id: 'S-011', species_code: 'african-boxthorn', lga_code: '90002', observed_on: '2026-08-08', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-011', lon: 145.0844, lat: -37.7102 },
  { sighting_id: 'S-012', species_code: 'blackberry', lga_code: '90002', observed_on: '2026-09-09', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-012', lon: 145.1401, lat: -37.6855 },
  { sighting_id: 'S-013', species_code: 'willow', lga_code: '90002', observed_on: '2026-09-23', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-013', lon: 145.1012, lat: -37.7913 },
  { sighting_id: 'S-014', species_code: 'african-boxthorn', lga_code: '90002', observed_on: '2026-10-08', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-014', lon: 145.1583, lat: -37.7429 },

  // Tallow Creek (90003) — 4 sightings
  { sighting_id: 'S-015', species_code: 'willow', lga_code: '90003', observed_on: '2026-07-21', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-015', lon: 144.8351, lat: -37.8752 },
  { sighting_id: 'S-016', species_code: 'blackberry', lga_code: '90003', observed_on: '2026-08-14', provider: 'Sample Survey C', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-016', lon: 144.9114, lat: -37.8936 },
  { sighting_id: 'S-017', species_code: 'african-boxthorn', lga_code: '90003', observed_on: '2026-09-12', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-017', lon: 144.8628, lat: -37.9711 },
  { sighting_id: 'S-018', species_code: 'blackberry', lga_code: '90003', observed_on: '2026-10-06', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-018', lon: 144.9502, lat: -37.9422 },

  // Redgum Shire (90004) — 2 sightings
  { sighting_id: 'S-019', species_code: 'willow', lga_code: '90004', observed_on: '2026-08-22', provider: 'Sample Survey A', licence: 'CC-BY', source_url: 'https://example.org/sightings/S-019', lon: 145.0419, lat: -37.8825 },
  { sighting_id: 'S-020', species_code: 'african-boxthorn', lga_code: '90004', observed_on: '2026-09-29', provider: 'Sample Survey B', licence: 'CC0', source_url: 'https://example.org/sightings/S-020', lon: 145.1487, lat: -37.9684 },
];
