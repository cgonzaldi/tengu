// Runs before GeoLibre starts: opens the Tengu project and registers the Tengu panel.
(() => {
  const KEY = 'geolibre.desktopSettings';
  const PLUGIN = `${location.origin}/tengu/plugin/plugin.json`;
  let settings = {};
  try { settings = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* start clean */ }
  const others = (settings.pluginManifestUrls ?? []).filter((url) => url !== PLUGIN);
  localStorage.setItem(KEY, JSON.stringify({ ...settings, pluginManifestUrls: [PLUGIN, ...others] }));

  const page = new URL(location.href);
  if (!page.searchParams.has('url')) {
    page.searchParams.set('url', `${location.origin}/project/tengu.geolibre.json`);
    history.replaceState(null, '', page);
  }
})();
