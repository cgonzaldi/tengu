# Design

Tengu helps an environmental company decide what to do next from the records it already keeps. This page records how it is put
together and why.

## The page

The page is GeoLibre v3.16.0, unchanged. Tengu adds two things when the gateway serves it:

| Part | How |
|---|---|
| SYT colours | `web/theme.css` sets GeoLibre's own colour variables, light and dark |
| Tengu panel | `web/plugin/` is a GeoLibre plugin. `web/boot.js` registers it and opens the Tengu project before GeoLibre starts |

There is no fork and no build step. GeoLibre does not document this way of loading, so its version is pinned in `compose.yml` and
`tests/e2e/specs/map.spec.ts` checks it. If a later version breaks it, the plugin can be built into an image from GeoLibre's source.

`web/sw.js` replaces GeoLibre's offline worker, which would keep serving an old copy of the page.

## The panel

The panel reads every record once, through `records`, and adds them up in the browser, so filters answer at once and every tab uses
the same numbers. Records with no location are in those totals, and the panel says how many the map cannot show.

Each chart ignores its own filter, so its other bars stay available to pick. A chosen site is not a map filter: the map moves to it,
and the other sites stay so another can be clicked.

Charts use one colour. Many kinds of work or species in many colours would be hard to tell apart, so names and lengths carry the meaning.

## Next work

- **An order comes before a forecast.** When a client has asked for work, that date is used. A forecast is shown only as a range.
- **A passed date is not called overdue without an order.** It is listed under "Check the records", because the work may be done and
  not yet recorded.
- **Old open orders are left out** after 90 days past their date, and sites with no visit for a long time are listed as "May have ended".
- **A model is used only when it is better.** Each output uses a simple rule, such as the site's usual gap, unless a model is clearly better
  on visits it has not seen. See [contract.md](contract.md#forecast).
- **Weather chooses the day, not the date.** Visible limits in `geo.day_rule` decide which days suit each type of work.

## Is the land improving?

The panel compares the last 12 months of complete records with the 12 months before, so both hold the same seasons. It uses sites with at
least two visits in each. It shows weed species and litres of mix for each visit, and leaves out hours, because logged hours tend to
repeat the hours that were asked for. It is an indirect sign and the panel says so.

## Numbers

- **Hours** count all people together.
- **Litres of mix** are never added across ingredients: one tank can hold a herbicide, a dye and a surfactant. A day's tank litres are
  those of its largest ingredient. Records do not number the tanks, so a day with several different tanks is counted low.
- **Gap**, in the API, is a council's share of sightings minus its share of orders, in percentage points. It is illustrative, because
  sightings are a sample of at most 600 records per species and follow where people look.

## Sample data

`pipeline/generate.py` invents the sites, orders, logs, chemicals and weed cover. Dates follow today, so next work always has something to
show. Logs sit 0.5 to 3 kilometres from their site, so they can be told apart at city scale. The invented sites repeat neatly, so the
forecast looks better on the sample than it would on real records.

## Tokens

Every API call needs a token, including calls from Tengu's own page. The `seed` service issues the page's token and the gateway adds it on
the server, so it never reaches the browser. The gateway passes on read-only functions only. A company has one token, never one for each
client: a client is only an ID in its records.

## Look

| Use | Colour |
|---|---|
| Background and text | Bone `#F4F1EA`, Canopy `#1C2A22` |
| Bars, work logs, and coming work | Water `#346B7A`. In dark mode the bars are `#6FB1C2` |
| Due or overdue work | Ochre `#D9A441` |
| Check the records | Bone with a Canopy line |
| Weed sightings | Moss `#7A9A6A` |
| Work orders | Canopy `#1C2A22` |
| Council areas | Lichen `#D6DEC8` with a Stone `#5A6460` line |

A state always has its name beside its colour in the panel. All text meets WCAG AA in light and dark.
