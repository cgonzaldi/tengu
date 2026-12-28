# Design

Tengu shows two things side by side: where weeds were seen, and where weed control work is planned or done. This page
records how it is put together and why.

## The page

`web/` is plain HTML, CSS and JavaScript with no build step. It holds the filters, totals, charts and comparison table.
The map is GeoLibre, shown in a frame and driven through its documented embed messages.

GeoLibre has its own dashboard, but it does not suit a read-only page: it does not open by itself, is missing from the
viewer layout, and its charts filter one layer at a time. Tengu needs one filter to change the map, the totals and the
charts together.

Two details follow from GeoLibre v3.16.0:

- A layer's data cannot be replaced after it is added. When the filters change, the page adds a new council layer and
  hides the last one. Views already drawn are reused.
- No message is sent when a project opened by link has loaded. The page asks for the layer list until it is ready.

## Numbers

Totals, charts and council figures always come from the API, never from counting points on the map. The same filters
therefore give the same figures on the page, in the API and in the database.

"Gap" is a council's share of sightings minus its share of orders, in percentage points. It is illustrative. Sightings
are a sample of at most 600 records per species, and work orders are invented.

## Work logs

A work log is one activity on one day: how many people, how many hours, and a short note. Logs belong to a work order and
sit 0.5 to 3 kilometres from its site, so they can be seen beside it at city scale. They are invented by `pipeline/generate.py`. The mix
of activities is set by rounded weights in that file.

The map shows all activities in one colour, with a selector to show one at a time. Seven colours on small points would be
hard to tell apart. The selector changes the map only. Totals and charts always cover every activity.

## Tokens

Every API call needs a token, including calls from Tengu's own page. The `seed` service issues the page's token and the
gateway adds it on the server, so it never reaches the browser. The gateway allows reads of five functions only.

## Look

| Use | Colour |
|---|---|
| Background and text | Bone `#F4F1EA`, Canopy `#1C2A22` |
| Sightings and bars | Water `#346B7A` |
| Work orders on the map | Ochre `#D9A441` |
| Work logs on the map | Canopy `#1C2A22` |
| Council shading | One green ramp, light to dark |
| Gap shading | Bark to Water, with a neutral middle |
