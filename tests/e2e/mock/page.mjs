// Plain HTML/SVG/CSS mock page served at / by the Tengu mock server.
// Implements the exact visible labels specified in docs/contract.md without tokens.

export function renderMockPage() {
  return `<!doctype html>
<html lang="en-AU">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Tengu — Sample data</title>
  <style>
    :root {
      --bg: #f5f7f5;
      --surface: #ffffff;
      --border: #d5ddd6;
      --ink: #1e2a23;
      --muted: #526258;
      --accent: #2f664b;
      --accent-soft: #e6f0ea;
      --sighting: #b35a24;
      --order: #1f5f8b;
      --warn-bg: #f6efe0;
      --warn-ink: #6a4c14;
      --gap-high: #e8c7b3;
      --gap-mid: #f3ede5;
      --gap-low: #cfe0ec;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--ink);
      font-size: 16px;
      line-height: 1.4;
    }
    header {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 16px 28px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand {
      display: flex;
      align-items: baseline;
      gap: 12px;
    }
    .brand h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .brand span {
      color: var(--muted);
      font-size: 15px;
    }
    .sample-badge {
      display: inline-block;
      background: var(--warn-bg);
      color: var(--warn-ink);
      border: 1px solid #dfd0ac;
      border-radius: 4px;
      padding: 4px 12px;
      font-size: 14px;
      font-weight: 600;
    }
    main {
      display: grid;
      grid-template-columns: 320px 1fr 420px;
      gap: 20px;
      padding: 20px 28px;
      min-height: calc(100vh - 118px);
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .panel h2 {
      margin: 0 0 8px 0;
      font-size: 15px;
      font-weight: 600;
      color: var(--muted);
      text-transform: none;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-bottom: 12px;
    }
    .field label {
      font-size: 14px;
      font-weight: 600;
    }
    select {
      width: 100%;
      padding: 8px 10px;
      font-size: 15px;
      border: 1px solid var(--border);
      border-radius: 4px;
      background: #fff;
      color: var(--ink);
    }
    .layers {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .layer-item {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 15px;
      cursor: pointer;
    }
    .layer-item input {
      width: 18px;
      height: 18px;
      accent-color: var(--accent);
    }
    .swatch {
      width: 12px;
      height: 12px;
      border-radius: 2px;
      display: inline-block;
      margin-left: auto;
    }
    .swatch-council { background: var(--accent-soft); border: 1px solid var(--accent); }
    .swatch-sighting { background: var(--sighting); border-radius: 50%; }
    .swatch-order { background: var(--order); }
    .tiles {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
    }
    .tile {
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 12px 14px;
      background: #fafcfa;
    }
    .tile-label {
      font-size: 13px;
      color: var(--muted);
      font-weight: 600;
    }
    .tile-value {
      font-size: 32px;
      font-weight: 600;
      margin-top: 4px;
      font-variant-numeric: tabular-nums;
    }
    .map-wrap {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .map-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 14px;
      color: var(--muted);
    }
    #map-svg {
      width: 100%;
      height: 620px;
      background: #edf2ee;
      border: 1px solid var(--border);
      border-radius: 4px;
      display: block;
    }
    .chart-box svg {
      width: 100%;
      height: 150px;
      display: block;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      font-variant-numeric: tabular-nums;
    }
    th, td {
      padding: 7px 6px;
      border-bottom: 1px solid var(--border);
      text-align: right;
    }
    th:first-child, td:first-child { text-align: left; }
    tr.highest-gap {
      background: #fdf6f1;
      font-weight: 600;
    }
    .note {
      font-size: 13px;
      color: var(--muted);
      margin: 0;
    }
    footer {
      border-top: 1px solid var(--border);
      background: var(--surface);
      padding: 12px 28px;
      display: flex;
      justify-content: space-between;
      font-size: 13px;
      color: var(--muted);
    }
    .council-poly {
      stroke: #466152;
      stroke-width: 1.5;
      cursor: pointer;
    }
    .council-label {
      font-size: 13px;
      font-weight: 600;
      fill: #1e2a23;
      pointer-events: none;
    }
    .council-meta {
      font-size: 11px;
      fill: #3d4d43;
      pointer-events: none;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <h1>Tengu</h1>
      <span>Weed sightings and work orders by council area (mock viewer)</span>
    </div>
    <span class="sample-badge">Sample data</span>
  </header>

  <main>
    <aside class="panel" aria-label="Filters and layers">
      <section>
        <h2>Filters</h2>
        <div class="field">
          <label for="species-select">Species</label>
          <select id="species-select" name="species">
            <option value="">All species</option>
          </select>
        </div>
        <div class="field">
          <label for="council-select">Council</label>
          <select id="council-select" name="council">
            <option value="">All councils</option>
          </select>
        </div>
      </section>

      <section>
        <h2>Layers</h2>
        <div class="layers">
          <label class="layer-item">
            <input type="checkbox" id="layer-councils" checked />
            <span>Council areas</span>
            <span class="swatch swatch-council" aria-hidden="true"></span>
          </label>
          <label class="layer-item">
            <input type="checkbox" id="layer-sightings" checked />
            <span>Weed sightings</span>
            <span class="swatch swatch-sighting" aria-hidden="true"></span>
          </label>
          <label class="layer-item">
            <input type="checkbox" id="layer-orders" checked />
            <span>Work orders</span>
            <span class="swatch swatch-order" aria-hidden="true"></span>
          </label>
          <label class="layer-item">
            <input type="checkbox" id="layer-logs" checked />
            <span>Work logs</span>
          </label>
        </div>
      </section>

      <section>
        <h2>Gap comparison</h2>
        <p class="note">
          Gap is illustrative. It shows each council's share of sightings minus its share of orders (percentage points).
        </p>
        <table aria-label="Gap comparison table">
          <thead>
            <tr>
              <th>Council</th>
              <th>Sightings</th>
              <th>Orders</th>
              <th>Gap (pp)</th>
            </tr>
          </thead>
          <tbody id="gap-tbody"></tbody>
        </table>
      </section>
    </aside>

    <section class="map-wrap" aria-label="Map">
      <div class="map-header">
        <span id="map-status">EPSG:4326 synthetic grid</span>
        <span>Operator: Cristobal-Eco-Lab (invented)</span>
      </div>
      <svg id="map-svg" viewBox="0 0 800 620" role="img" aria-label="Council areas, weed sightings, work orders and work logs map">
        <g id="layer-group-councils"></g>
        <g id="layer-group-sightings"></g>
        <g id="layer-group-orders"></g>
      </svg>
      <p class="note" id="gap-highlight">Gap is illustrative.</p>
    </section>

    <aside class="panel" aria-label="Dashboard">
      <section class="tiles" aria-label="Dashboard tiles">
        <div class="tile" role="region" aria-label="Orders">
          <div class="tile-label">Orders</div>
          <div class="tile-value" id="tile-orders">0</div>
        </div>
        <div class="tile" role="region" aria-label="Open orders">
          <div class="tile-label">Open orders</div>
          <div class="tile-value" id="tile-open-orders">0</div>
        </div>
        <div class="tile" role="region" aria-label="Sites">
          <div class="tile-label">Sites</div>
          <div class="tile-value" id="tile-sites">0</div>
        </div>
        <div class="tile" role="region" aria-label="Sightings">
          <div class="tile-label">Sightings</div>
          <div class="tile-value" id="tile-sightings">0</div>
        </div>
      </section>

      <section class="chart-box" aria-label="Orders by month">
        <h2>Orders by month</h2>
        <svg id="chart-month" viewBox="0 0 380 150" role="img" aria-label="Orders by month chart"></svg>
      </section>

      <section class="chart-box" aria-label="Orders by status">
        <h2>Orders by status</h2>
        <svg id="chart-status" viewBox="0 0 380 150" role="img" aria-label="Orders by status chart"></svg>
      </section>

      <section class="chart-box" aria-label="Hours by activity">
        <h2>Hours by activity</h2>
        <p class="note" id="log-total"></p>
      </section>
    </aside>
  </main>

  <footer>
    <span>Work orders, sites and tasks are invented sample records.</span>
    <span>Sightings are a sample of at most 600 records per species; counts do not compare how common two species are.</span>
    <span>Active ingredients: Example only, not application advice.</span>
  </footer>

  <script type="module">
    const speciesSelect = document.getElementById('species-select');
    const councilSelect = document.getElementById('council-select');
    const layerCouncils = document.getElementById('layer-councils');
    const layerSightings = document.getElementById('layer-sightings');
    const layerOrders = document.getElementById('layer-orders');

    const groupCouncils = document.getElementById('layer-group-councils');
    const groupSightings = document.getElementById('layer-group-sightings');
    const groupOrders = document.getElementById('layer-group-orders');

    const NS = 'http://www.w3.org/2000/svg';
    const BOUNDS = { minLon: 144.77, maxLon: 145.21, minLat: -38.04, maxLat: -37.62 };
    const W = 800;
    const H = 620;

    function project(lon, lat) {
      const x = ((lon - BOUNDS.minLon) / (BOUNDS.maxLon - BOUNDS.minLon)) * (W - 60) + 30;
      const y = ((BOUNDS.maxLat - lat) / (BOUNDS.maxLat - BOUNDS.minLat)) * (H - 60) + 30;
      return [x, y];
    }

    function el(tag, attrs = {}, parent) {
      const node = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, String(v));
      }
      if (parent) parent.appendChild(node);
      return node;
    }

    function buildQuery() {
      const params = new URLSearchParams();
      if (speciesSelect.value) params.set('p_species', speciesSelect.value);
      if (councilSelect.value) params.set('p_council', councilSelect.value);
      const qs = params.toString();
      return qs ? '?' + qs : '';
    }

    function gapFill(gap) {
      if (gap === null || gap === undefined) return '#eef2ef';
      if (gap >= 15) return '#e8c7b3';
      if (gap > 0) return '#f2dfd2';
      if (gap <= -15) return '#c8dceb';
      if (gap < 0) return '#dde9f2';
      return '#e6efe9';
    }

    function renderBarChart(svgId, items, labelKey, valueKey, colour) {
      const svg = document.getElementById(svgId);
      svg.replaceChildren();
      if (!items.length) {
        const text = el('text', { x: 190, y: 78, 'text-anchor': 'middle', fill: '#526258', 'font-size': 13 }, svg);
        text.textContent = 'No matching orders';
        return;
      }
      const maxVal = Math.max(1, ...items.map((item) => item[valueKey]));
      const slot = 340 / items.length;
      const barW = Math.min(48, slot - 16);
      items.forEach((item, idx) => {
        const val = item[valueKey];
        const barH = (val / maxVal) * 86;
        const x = 20 + idx * slot + (slot - barW) / 2;
        const y = 108 - barH;
        el('rect', { x, y, width: barW, height: Math.max(2, barH), rx: 3, fill: colour }, svg);
        const valTxt = el('text', {
          x: x + barW / 2,
          y: Math.max(14, y - 6),
          'text-anchor': 'middle',
          fill: '#1e2a23',
          'font-size': 12,
          'font-weight': 600,
        }, svg);
        valTxt.textContent = String(val);
        const lbl = el('text', {
          x: x + barW / 2,
          y: 128,
          'text-anchor': 'middle',
          fill: '#526258',
          'font-size': 11,
        }, svg);
        lbl.textContent = String(item[labelKey]).replace('_', ' ');
      });
    }

    function applyLayerVisibility() {
      groupCouncils.style.display = layerCouncils.checked ? '' : 'none';
      groupSightings.style.display = layerSightings.checked ? '' : 'none';
      groupOrders.style.display = layerOrders.checked ? '' : 'none';
    }

    async function refresh(initial = false) {
      const qs = buildQuery();
      const [summary, councilsGeo, sightingsGeo, ordersGeo] = await Promise.all([
        fetch('/api/rpc/summary' + qs).then((r) => r.json()),
        fetch('/api/rpc/councils_geojson' + qs).then((r) => r.json()),
        fetch('/api/rpc/sightings_geojson' + qs).then((r) => r.json()),
        fetch('/api/rpc/work_orders_geojson' + qs).then((r) => r.json()),
      ]);

      if (initial) {
        summary.by_species.forEach((sp) => {
          const opt = document.createElement('option');
          opt.value = sp.species_code;
          opt.textContent = sp.common_name;
          speciesSelect.appendChild(opt);
        });
        summary.by_council.forEach((c) => {
          const opt = document.createElement('option');
          opt.value = c.lga_code;
          opt.textContent = c.lga_name;
          councilSelect.appendChild(opt);
        });
      }

      document.getElementById('tile-orders').textContent = String(summary.totals.orders);
      document.getElementById('tile-open-orders').textContent = String(summary.totals.open_orders);
      document.getElementById('tile-sites').textContent = String(summary.totals.sites);
      document.getElementById('tile-sightings').textContent = String(summary.totals.sightings);

      renderBarChart('chart-month', summary.by_month, 'month', 'orders', '#1f5f8b');
      renderBarChart('chart-status', summary.by_status, 'status', 'orders', '#2f664b');

      document.getElementById('log-total').textContent = summary.work_logs.logs
        ? summary.work_logs.logs.toLocaleString('en-AU') + ' work logs, ' + summary.work_logs.hours.toLocaleString('en-AU') + ' hours.'
        : 'No work logs match these filters.';

      // Gap table
      const tbody = document.getElementById('gap-tbody');
      tbody.replaceChildren();
      const ranked = [...summary.by_council]
        .filter((c) => c.gap !== null)
        .sort((a, b) => b.gap - a.gap);
      const topGap = ranked[0] ?? null;

      summary.by_council.forEach((c) => {
        const tr = document.createElement('tr');
        if (topGap && c.lga_code === topGap.lga_code) tr.className = 'highest-gap';
        const gapText = c.gap === null ? 'n/a' : (c.gap > 0 ? '+' : '') + c.gap.toFixed(1);
        tr.innerHTML =
          '<td>' + c.lga_name + '</td>' +
          '<td>' + c.sightings + '</td>' +
          '<td>' + c.orders + '</td>' +
          '<td>' + gapText + '</td>';
        tbody.appendChild(tr);
      });

      const highlight = document.getElementById('gap-highlight');
      if (topGap) {
        const sign = topGap.gap > 0 ? '+' : '';
        highlight.textContent =
          'Highest illustrative gap: ' + topGap.lga_name + ' (' + sign + topGap.gap.toFixed(1) + ' percentage points).';
      } else {
        highlight.textContent = 'Gap is illustrative. Unavailable when total sightings or orders is zero.';
      }

      // Map: councils
      groupCouncils.replaceChildren();
      councilsGeo.features.forEach((feature) => {
        const ring = feature.geometry.coordinates[0][0];
        const pts = ring.map(([lon, lat]) => project(lon, lat));
        const d = pts.map(([x, y], i) => (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1)).join(' ') + ' Z';
        const p = feature.properties;
        const poly = el('path', {
          d,
          fill: gapFill(p.gap),
          class: 'council-poly',
          'data-council': p.lga_code,
        }, groupCouncils);
        poly.addEventListener('click', () => {
          councilSelect.value = councilSelect.value === p.lga_code ? '' : p.lga_code;
          refresh(false);
        });
        const xs = pts.slice(0, -1).map(([x]) => x);
        const ys = pts.slice(0, -1).map(([, y]) => y);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cy = Math.min(...ys) + 26;
        const label = el('text', { x: cx, y: cy, 'text-anchor': 'middle', class: 'council-label' }, groupCouncils);
        label.textContent = p.lga_name;
        const meta = el('text', { x: cx, y: cy + 16, 'text-anchor': 'middle', class: 'council-meta' }, groupCouncils);
        const gapTxt = p.gap === null ? 'n/a' : (p.gap > 0 ? '+' : '') + p.gap.toFixed(1) + ' pp';
        meta.textContent = 'Gap (illustrative): ' + gapTxt;
      });

      // Map: sightings
      groupSightings.replaceChildren();
      sightingsGeo.features.forEach((feature) => {
        const [x, y] = project(feature.geometry.coordinates[0], feature.geometry.coordinates[1]);
        const c = el('circle', {
          cx: x.toFixed(1),
          cy: y.toFixed(1),
          r: 6,
          fill: '#b35a24',
          'fill-opacity': '0.88',
          stroke: '#ffffff',
          'stroke-width': 1.5,
        }, groupSightings);
        const title = el('title', {}, c);
        title.textContent = feature.properties.common_name + ' (' + feature.properties.observed_on + ')';
      });

      // Map: orders
      groupOrders.replaceChildren();
      ordersGeo.features.forEach((feature) => {
        const [x, y] = project(feature.geometry.coordinates[0], feature.geometry.coordinates[1]);
        const rect = el('rect', {
          x: (x - 6).toFixed(1),
          y: (y - 6).toFixed(1),
          width: 12,
          height: 12,
          rx: 2,
          fill: '#1f5f8b',
          stroke: '#ffffff',
          'stroke-width': 1.5,
        }, groupOrders);
        const title = el('title', {}, rect);
        title.textContent = feature.properties.order_id + ': ' + feature.properties.site_name + ' (' + feature.properties.status + ')';
      });

      applyLayerVisibility();
      document.getElementById('map-status').textContent =
        councilsGeo.features.length + ' council areas, ' +
        sightingsGeo.features.length + ' sightings, ' +
        ordersGeo.features.length + ' orders';
    }

    speciesSelect.addEventListener('change', () => refresh(false));
    councilSelect.addEventListener('change', () => refresh(false));
    layerCouncils.addEventListener('change', applyLayerVisibility);
    layerSightings.addEventListener('change', applyLayerVisibility);
    layerOrders.addEventListener('change', applyLayerVisibility);

    refresh(true);
  </script>
</body>
</html>
`;
}
