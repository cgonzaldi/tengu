# Design

Tengu shows what weed control work was done, and where. This page records how it is put together and why.

## The page

`web/` is plain HTML, CSS and JavaScript with no build step. The map is GeoLibre, shown in a frame and driven through its
documented embed messages.

The centre of the page is the histogram of sites: one bar per site, highest first, under the full width of the map. It
shows at a glance whether the work is spread out or falls on a few sites. A bar is also a filter, and so are the bars for
works and months. Each chart ignores its own filter, so the other bars stay available to pick.

Work orders, weed sightings and council areas give context. The first two are hidden until someone turns them on.

GeoLibre has its own dashboard, but it does not suit a read-only page: it does not open by itself, is missing from the
viewer layout, and its charts filter one layer at a time.

GeoLibre v3.16.0 sends no message when a project opened by link has loaded. The page asks for the layer list until it is
ready.

## Numbers

The page reads every work log once from the API and adds them up in the browser, so filters answer at once. Hours count all
people together. The API's `summary` gives the same totals for the filters it supports, and also the council figures.

"Gap" in the API is a council's share of sightings minus its share of orders, in percentage points. It is illustrative.
Sightings are a sample of at most 600 records per species, and work orders are invented.

## Work logs

A work log is one activity on one day: how many people, how many hours, and a short note. Logs belong to a work order and
sit 0.5 to 3 kilometres from its site, so they can be told apart at city scale. Logs and sites are invented by
`pipeline/generate.py`. The mix of activities is set by rounded weights in that file.

## Tokens

Every API call needs a token, including calls from Tengu's own page. The `seed` service issues the page's token and the
gateway adds it on the server, so it never reaches the browser. The gateway allows reads of five functions only.

## Look

| Use | Colour |
|---|---|
| Background and text | Bone `#F4F1EA`, Canopy `#1C2A22` |
| Bars, and sightings on the map | Water `#346B7A` |
| Selected bar | Forest `#2F5D46` |
| Work logs on the map | Ochre `#D9A441` |
| Work orders on the map | Canopy `#1C2A22` |
| Council areas | Lichen `#D6DEC8` with a Stone `#5A6460` line |

Seven colours for seven kinds of work would be hard to tell apart on small points, so the map uses one and the `Works` filter
picks a kind.
