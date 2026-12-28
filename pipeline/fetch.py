"""Process ABS boundaries and retrieve a repeatable sample of public ALA records."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime
from hashlib import sha256
import json
from pathlib import Path
from uuid import UUID

import httpx

from pipeline.species import SPECIES

PUBLIC = Path(__file__).resolve().parents[1] / "data/public"
ABS = ("https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/"
       "edition-3-july-2021-june-2026/access-and-downloads/digital-boundary-files")
ALA = "https://biocache-ws.ala.org.au/ws/occurrences/search"
COUNCILS = """
Banyule|Bayside (Vic.)|Boroondara|Brimbank|Cardinia|Casey|Darebin|Frankston|Glen Eira|
Greater Dandenong|Hobsons Bay|Hume|Kingston (Vic.)|Knox|Manningham|Maribyrnong|Maroondah|
Melbourne|Melton|Merri-bek|Monash|Moonee Valley|Mornington Peninsula|Nillumbik|Port Phillip|
Stonnington|Whitehorse|Whittlesea|Wyndham|Yarra|Yarra Ranges
""".replace("\n", "").split("|")
# Naturalised members listed by Weeds of Australia under Scientific Name.
# https://keyserver.lucidcentral.org/weeds/data/media/Html/rubus_fruticosus_sp__agg.htm
# Also accept the aggregate name, its ALA backbone name, and records of R. ulmifolius
# identified to species rather than to either of the two listed varieties.
BLACKBERRY_NAMES = (
    "Rubus anglocandicans",
    "Rubus cissburiensis",
    "Rubus echinatus",
    "Rubus erythrops",
    "Rubus fruticosus",
    "Rubus fruticosus agg.",
    "Rubus laciniatus",
    "Rubus leightonii",
    "Rubus leucostachys",
    "Rubus phaeocarpus",
    "Rubus polyanthemus",
    "Rubus riddelsdellii",
    "Rubus rubritinctus",
    "Rubus ulmifolius",
    "Rubus ulmifolius var. anoplothyrsus",
    "Rubus ulmifolius var. ulmifolius",
    "Rubus vestitus",
)
ALA_QUERIES = {
    "blackberry": "scientificName:(" + " OR ".join(f'"{name}"' for name in BLACKBERRY_NAMES) + ")",
    "willow": 'genus:Salix',
    "prickly-pear": 'genus:Opuntia',
}


def boundaries(source):
    import geopandas as gpd
    from shapely import coverage_is_valid, coverage_simplify, orient_polygons, set_precision
    from shapely.geometry import MultiPolygon, mapping

    source = source / "LGA_2025_AUST_GDA2020.shp" if source.is_dir() else source
    frame = gpd.read_file(source, where="STE_CODE21 = '2'", columns=["LGA_CODE25", "LGA_NAME25", "STE_CODE21"])
    frame = frame[frame.LGA_NAME25.isin(COUNCILS)].sort_values("LGA_CODE25").to_crs(4326)
    if sorted(frame.LGA_NAME25) != sorted(COUNCILS):
        raise ValueError("Expected the 31 metropolitan Melbourne LGAs")
    original = frame.geometry.to_numpy()
    if not coverage_is_valid(original):
        raise ValueError("ABS source is not an edge-matched coverage")
    # Simplify shared boundaries together, then use the same grid as the API.
    shapes = set_precision(coverage_simplify(original, 0.00055), 0.00001)
    if not coverage_is_valid(shapes) or any(g.is_empty for g in shapes):
        raise ValueError("Simplification did not preserve the coverage")
    features = []
    for row, geom in zip(frame.itertuples(), orient_polygons(shapes), strict=True):
        geom = MultiPolygon([geom]) if geom.geom_type == "Polygon" else geom
        geometry = mapping(geom)
        geometry["coordinates"] = [
            [[(round(x, 5), round(y, 5)) for x, y in ring] for ring in polygon]
            for polygon in geometry["coordinates"]
        ]
        features.append({"type": "Feature", "geometry": geometry,
                         "properties": {"lga_code": row.LGA_CODE25, "lga_name": row.LGA_NAME25}})
    return {"type": "FeatureCollection", "features": features}


def sightings(councils):
    from shapely import contains_xy, from_wkb, prepare, union_all
    from shapely.geometry import shape

    region = union_all([shape(feature["geometry"]) for feature in councils["features"]])
    region_wkb = region.wkb
    west, south, east, north = region.bounds
    filters = [
        f"decimalLongitude:[{west} TO {east}]",
        f"decimalLatitude:[{south} TO {north}]",
        "eventDate:[2015-01-01T00:00:00Z TO *]",
    ]

    def sample(item):
        local_region = from_wkb(region_wkb)
        prepare(local_region)
        code, _, botanical = item
        query = ALA_QUERIES.get(code, f'scientificName:"{botanical}"')
        fields = "id,decimalLatitude,decimalLongitude,eventDate,dataResourceName,license"
        if code == "blackberry":
            fields += ",scientificName"
        records = {}
        offset = 0
        limit = 100
        while len(records) < 600:
            response = client.get(ALA, params={
                "q": query, "fq": filters, "fl": fields,
                "pageSize": limit, "startIndex": offset, "sort": "id", "dir": "asc", "facet": "false",
            })
            response.raise_for_status()
            result = response.json()
            if result.get("status") != "OK":
                raise ValueError(f"ALA search failed for {code}")
            page = result["occurrences"]
            for record in page:
                licence = record.get("license", "").split(" ", 1)[0]
                provider = record.get("dataResourceName")
                if licence not in {"CC-BY", "CC0"} or not provider:
                    continue
                source_taxon = record.get("scientificName")
                if code == "blackberry" and source_taxon not in BLACKBERRY_NAMES:
                    continue
                lon, lat = record["decimalLongitude"], record["decimalLatitude"]
                if not contains_xy(local_region, lon, lat):
                    continue
                observed = datetime.fromtimestamp(record["eventDate"] / 1000, UTC).date()
                if observed < date(2015, 1, 1):
                    continue
                identifier = str(UUID(record["uuid"]))
                records[identifier] = {
                    "sighting_id": identifier, "species_code": code, "observed_on": observed.isoformat(),
                    "provider": provider, "licence": licence, "longitude": lon, "latitude": lat,
                    "source_url": f"https://biocache.ala.org.au/occurrences/{identifier}",
                }
                if code == "blackberry":
                    records[identifier]["source_taxon"] = source_taxon
                if len(records) == 600:
                    break
            offset += len(page)
            if not page or offset >= result["totalRecords"]:
                break
        return list(records.values())

    with httpx.Client(timeout=60, transport=httpx.HTTPTransport(retries=2)) as client:
        with ThreadPoolExecutor(max_workers=4) as pool:
            rows = [row for batch in pool.map(sample, SPECIES) for row in batch]
    return sorted(rows, key=lambda row: (row["species_code"], row["sighting_id"]))


def encode(value):
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def fetch(source):
    councils = boundaries(source)
    rows = sightings(councils)
    if not rows:
        raise ValueError("ALA returned no eligible sightings")
    files = {
        "councils.geojson": (councils, ABS, "CC-BY 4.0",
                            "Australian Bureau of Statistics, ASGS Edition 3, 2025 Local Government Areas (simplified)",
                            len(councils["features"])),
        "sightings.json": (rows, ALA, "CC-BY or CC0 (per record)",
                           "Atlas of Living Australia and contributing datasets (see provider and source_url per record)",
                           len(rows)),
    }
    manifest = {}
    for name, (value, source_url, licence, credit, count) in files.items():
        raw = encode(value)
        if name == "councils.geojson" and len(raw) >= 2_000_000:
            raise ValueError("Council output is over the size limit")
        manifest[name] = dict(source=source_url, licence=licence, credit=credit,
                              date_fetched=datetime.now(UTC).date().isoformat(), row_count=count,
                              sha256=sha256(raw).hexdigest())
        (PUBLIC / name).write_bytes(raw)
    (PUBLIC / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="ABS 2025 LGA shapefile or its directory")
    fetch(parser.parse_args().source)
