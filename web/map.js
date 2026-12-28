// Drives the GeoLibre map through its embed messages.
// https://geolibre.app/user-guide/embedding/

const HOME = { center: [145.1, -37.88], zoom: 8.7, duration: 600 };

function boundsOf(collection) {
  const box = [180, 90, -180, -90];
  const visit = (value) => {
    if (typeof value[0] === 'number') {
      box[0] = Math.min(box[0], value[0]); box[1] = Math.min(box[1], value[1]);
      box[2] = Math.max(box[2], value[0]); box[3] = Math.max(box[3], value[1]);
    } else value.forEach(visit);
  };
  collection.features.forEach((feature) => visit(feature.geometry.coordinates));
  return box;
}

export function connectMap(frame) {
  const waiting = new Map();
  const drawn = new Set();
  const visible = { sightings: true, orders: true, logs: true, councils: true };
  let sequence = 0;
  let current = null;
  let lastCouncil = '';

  const ready = new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error('The map did not start')), 45000);
    addEventListener('message', ({ source, origin, data }) => {
      if (source !== frame.contentWindow || origin !== location.origin || data?.source !== 'geolibre') return;
      if (data.type === 'ready') resolve();
      if (data.type !== 'ack') return;
      const request = waiting.get(data.payload.requestId);
      waiting.delete(data.payload.requestId);
      if (data.payload.ok) request?.resolve(data.payload.result);
      else request?.reject(new Error(data.payload.error));
    });
  });
  const project = encodeURIComponent(`${location.origin}/project/tengu.geolibre.json`);
  frame.src = `/index.html?url=${project}&maponly&theme=light`;

  async function send(type, payload) {
    await ready;
    const requestId = `tengu-${++sequence}`;
    return new Promise((resolve, reject) => {
      waiting.set(requestId, { resolve, reject });
      frame.contentWindow.postMessage({ v: 2, type, payload, requestId }, location.origin);
      setTimeout(() => { if (waiting.delete(requestId)) reject(new Error(`${type} timed out`)); }, 15000);
    });
  }

  // GeoLibre sends no message when a project opened by link is in place, so ask for its layers.
  async function projectReady() {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const layers = await send('listLayers', {});
      if (layers.some((layer) => layer.id === 'sightings')) return;
      await new Promise((resolve) => { setTimeout(resolve, 200); });
    }
    throw new Error('The map project did not load');
  }
  const loaded = projectReady();
  loaded.catch(() => {});

  function pointFilter(dateField, speciesTest, view, extra = []) {
    const tests = [...extra];
    if (view.from) tests.push(['>=', ['get', dateField], view.from], ['<=', ['get', dateField], view.to]);
    if (view.species) tests.push(speciesTest);
    if (view.council) tests.push(['==', ['get', 'lga_code'], view.council]);
    return tests.length ? ['all', ...tests] : null;
  }

  async function show(view) {
    await loaded;
    if (!view.isCurrent()) return;
    // GeoLibre cannot change a layer's data, so each new view adds its own council layer and hides the last one.
    const id = `councils-${view.key}`;
    if (!drawn.has(id)) {
      drawn.add(id);
      await send('addLayer', { spec: {
        id, name: 'Council areas', type: 'geojson', source: { type: 'geojson' }, geojson: view.councils,
        visible: visible.councils, beforeId: 'sightings',
        capabilities: { query: true, create: false, update: false, delete: false },
        popup: {
          titleField: 'lga_name', showFeatureId: false,
          fields: [
            { field: 'orders', label: 'Orders' }, { field: 'open_orders', label: 'Open orders' },
            { field: 'sites', label: 'Sites' }, { field: 'sightings', label: 'Sightings' },
            { field: 'gap', label: 'Gap (illustrative)' },
          ],
        },
        style: {
          fillColor: view.scale[0].color, fillOpacity: 0.65, strokeColor: '#1C2A22', strokeWidth: 0.8,
          vectorStyleMode: 'graduated', vectorStyleProperty: view.field,
          vectorStyleStops: view.scale.map(({ value, color }) => ({ value, color })),
        },
      } });
    }
    const previous = current;
    current = id;
    await send('setLayerVisibility', { layerId: id, visible: visible.councils });
    if (previous && previous !== id) await send('setLayerVisibility', { layerId: previous, visible: false });
    await send('setFilter', { layerId: 'sightings',
      expression: pointFilter('observed_on', ['==', ['get', 'species_code'], view.species], view) });
    await send('setFilter', { layerId: 'orders',
      expression: pointFilter('scheduled_on', ['in', view.speciesName, ['get', 'species']], view) });
    await send('setFilter', { layerId: 'logs',
      expression: pointFilter('worked_on', ['in', view.speciesName, ['get', 'species']], view,
        view.activity ? [['==', ['get', 'activity'], view.activity]] : []) });
    if (view.council !== lastCouncil) {
      lastCouncil = view.council;
      await send('setView', view.council ? { bbox: boundsOf(view.councils) } : HOME);
    }
  }

  function toggle(layer, on) {
    visible[layer] = on;
    const layerId = layer === 'councils' ? current : layer;
    if (layerId) loaded.then(() => send('setLayerVisibility', { layerId, visible: on })).catch(console.error);
  }

  return { show, toggle };
}
