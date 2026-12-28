// Drives the GeoLibre map through its embed messages.
// https://geolibre.app/user-guide/embedding/

const HOME = { center: [145.1, -37.88], zoom: 8.7, duration: 600 };

function boundsOf(points) {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const edge = 0.01; // about a kilometre, so a single point still gives an area
  return [Math.min(...xs) - edge, Math.min(...ys) - edge, Math.max(...xs) + edge, Math.max(...ys) + edge];
}

export function connectMap(frame) {
  const waiting = new Map();
  let sequence = 0;
  let latest = 0;
  let framed = '';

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

  async function show(picked, rows) {
    const turn = ++latest;
    await loaded;
    if (turn !== latest) return;
    const tests = Object.entries(picked).filter(([, value]) => value).map(([field, value]) => ['==', ['get', field], value]);
    await send('setFilter', { layerId: 'logs', expression: tests.length ? ['all', ...tests] : null });
    // Move only when the place changes, not when the works or the month do.
    const place = picked.site_id || picked.client;
    if (turn !== latest || place === framed) return;
    framed = place;
    await send('setView', place && rows.length ? { bbox: boundsOf(rows.map((log) => log.point)) } : HOME);
  }

  function toggle(layerId, visible) {
    loaded.then(() => send('setLayerVisibility', { layerId, visible })).catch(console.error);
  }

  return { show, toggle };
}
