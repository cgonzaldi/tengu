"""Load the public data and fictional operations in one transaction."""
import argparse
import json
import os
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from pipeline.generate import PUBLIC, generate
from pipeline.species import SPECIES


def load(connection, public=PUBLIC, generated=None):
    councils = json.loads((public / "councils.geojson").read_text(encoding="utf-8"))["features"]
    sightings = json.loads((public / "sightings.json").read_text(encoding="utf-8"))
    sample = generate(public) if generated is None else generated
    with connection.transaction(), connection.cursor() as cur:
        cur.execute("""
            TRUNCATE geo.lga, geo.sighting, geo.site, geo.work_order,
                     geo.work_order_species, geo.work_order_task, geo.work_log
        """)
        cur.executemany("""
            INSERT INTO geo.lga VALUES (%s,%s,ST_Multi(ST_GeomFromGeoJSON(%s)))
        """, [(f["properties"]["lga_code"], f["properties"]["lga_name"], Jsonb(f["geometry"]))
              for f in councils])
        cur.executemany("""
            INSERT INTO geo.species (species_code,common_name,botanical_name,source)
            VALUES (%s,%s,%s,'tengu') ON CONFLICT (species_code) DO NOTHING
        """, SPECIES)
        cur.executemany("""
            INSERT INTO geo.sighting
            SELECT %(sighting_id)s,%(species_code)s,l.lga_code,%(observed_on)s,%(provider)s,
                   %(licence)s,%(source_url)s,p.geom
            FROM (SELECT ST_SetSRID(ST_MakePoint(%(longitude)s,%(latitude)s),4326) AS geom) p
            JOIN geo.lga l ON ST_Contains(l.geom,p.geom)
        """, sightings)
        cur.executemany("""
            INSERT INTO geo.site
            SELECT p.site_id,p.site_name,p.asset_type,
                   (SELECT lga_code FROM geo.lga l WHERE ST_Contains(l.geom,p.geom)),p.geom,p.client
            FROM (SELECT %s AS site_id,%s AS site_name,%s AS asset_type,
                         ST_SetSRID(ST_MakePoint(%s,%s),4326) AS geom,%s AS client) p
        """, sample["site"])
        cur.executemany("INSERT INTO geo.work_order VALUES (%s,%s,%s,%s,%s,%s,%s)", sample["work_order"])
        cur.executemany("INSERT INTO geo.work_order_species VALUES (%s,%s)", sample["work_order_species"])
        cur.executemany("INSERT INTO geo.work_order_task VALUES (%s,%s,%s,%s)", sample["work_order_task"])
        cur.executemany("""
            INSERT INTO geo.work_log
            VALUES (%s,%s,%s,%s,%s,%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326))
        """, sample["work_log"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generated", type=Path, help="Read the JSON produced by pipeline.generate")
    args = parser.parse_args()
    generated = json.loads(args.generated.read_text(encoding="utf-8")) if args.generated else None
    with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
        load(connection, generated=generated)
