"""Load the open data, and the invented sample unless this Tengu is for a company's own data."""
import argparse
import json
import os
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from pipeline.generate import PUBLIC, generate
from pipeline.species import SPECIES

SAMPLE_LABEL = "Sample data"


def claim(cur, sample, label):
    """One Tengu holds the sample or a company's data. Changing from one to the other is refused, so nothing is wiped."""
    # Insert first: of two loaders starting together, the second waits here and then sees what the first one chose.
    cur.execute("INSERT INTO geo.instance (sample_data,label) VALUES (%s,%s) ON CONFLICT DO NOTHING", (sample, label))
    row = cur.execute("SELECT sample_data FROM geo.instance FOR UPDATE").fetchone()
    if row[0] != sample:
        held = "sample" if row[0] else "company"
        raise SystemExit(f"This database holds {held} data. Use a new database to change TENGU_DATA. Nothing changed.")
    cur.execute("UPDATE geo.instance SET label = %s", (label,))


def load_open_data(cur, public):
    councils = json.loads((public / "councils.geojson").read_text(encoding="utf-8"))["features"]
    sightings = json.loads((public / "sightings.json").read_text(encoding="utf-8"))
    cur.executemany("""
        INSERT INTO geo.lga VALUES (%s,%s,ST_Multi(ST_GeomFromGeoJSON(%s)))
        ON CONFLICT (lga_code) DO UPDATE SET lga_name = excluded.lga_name, geom = excluded.geom
    """, [(f["properties"]["lga_code"], f["properties"]["lga_name"], Jsonb(f["geometry"])) for f in councils])
    cur.executemany("""
        INSERT INTO geo.species (species_code,common_name,botanical_name,source)
        VALUES (%s,%s,%s,'tengu') ON CONFLICT DO NOTHING
    """, SPECIES)
    cur.execute("TRUNCATE geo.sighting")
    cur.executemany("""
        INSERT INTO geo.sighting
        SELECT %(sighting_id)s,%(species_code)s,l.lga_code,%(observed_on)s,%(provider)s,
               %(licence)s,%(source_url)s,p.geom
        FROM (SELECT ST_SetSRID(ST_MakePoint(%(longitude)s,%(latitude)s),4326) AS geom) p
        JOIN geo.lga l ON ST_Contains(l.geom,p.geom)
    """, sightings)


def load_sample(cur, sample):
    cur.executemany("""
        INSERT INTO geo.site (site_id,site_name,asset_type,lga_code,geom,client_id)
        SELECT p.site_id,p.site_name,p.asset_type,
               (SELECT lga_code FROM geo.lga l WHERE ST_Contains(l.geom,p.geom)),p.geom,p.client_id
        FROM (SELECT %s AS site_id,%s AS site_name,%s AS asset_type,
                     ST_SetSRID(ST_MakePoint(%s,%s),4326) AS geom,%s AS client_id) p
    """, sample["site"])
    cur.executemany("""
        INSERT INTO geo.work_order (order_id,site_id,operator,order_type,scheduled_on,status,description,
                                    project_id,due_on,requested_hours,frequency_months)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, sample["work_order"])
    cur.executemany("INSERT INTO geo.work_order_species VALUES (%s,%s)", sample["work_order_species"])
    cur.executemany("INSERT INTO geo.work_order_task VALUES (%s,%s,%s,%s)", sample["work_order_task"])
    cur.executemany("""
        INSERT INTO geo.work_log (log_id,order_id,worked_on,activity,people,hours,note,geom)
        VALUES (%s,%s,%s,%s,%s,%s,%s,ST_SetSRID(ST_MakePoint(%s,%s),4326))
    """, sample["work_log"])
    cur.executemany("INSERT INTO geo.work_log_species VALUES (%s,%s,%s)", sample["work_log_species"])
    cur.executemany("""
        INSERT INTO geo.chemical_use (use_id,order_id,log_id,used_on,ingredient,mix_l,rate_per_l,rate_unit)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
    """, sample["chemical_use"])
    cur.execute("""
        UPDATE geo.work_order w SET geom = s.geom, location_source = 'site', techniques = ARRAY(
            SELECT DISTINCT activity FROM geo.work_log WHERE order_id = w.order_id ORDER BY activity)
        FROM geo.site s WHERE s.site_id = w.site_id
    """)


def load(connection, public=PUBLIC, generated=None):
    """Replace the sample. Running it again gives the same result."""
    sample = generate(public) if generated is None else generated
    with connection.transaction(), connection.cursor() as cur:
        claim(cur, True, SAMPLE_LABEL)
        cur.execute("""
            TRUNCATE geo.sighting, geo.forecast, geo.site, geo.work_order, geo.work_order_species,
                     geo.work_order_task, geo.work_log, geo.work_log_species, geo.chemical_use
        """)
        load_open_data(cur, public)
        load_sample(cur, sample)


def prepare_company(connection, label, public=PUBLIC):
    """Councils, species and sightings only. The company sends the rest through the API, and it is never touched here."""
    with connection.transaction(), connection.cursor() as cur:
        claim(cur, False, label)
        load_open_data(cur, public)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--generated", type=Path, help="Read the JSON produced by pipeline.generate")
    args = parser.parse_args()
    kind = os.environ.get("TENGU_DATA") or "sample"
    if kind not in ("sample", "company"):
        parser.error("TENGU_DATA must be sample or company")
    with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
        if kind == "company":
            prepare_company(connection, os.environ.get("TENGU_LABEL") or "Company data")
        else:
            generated = json.loads(args.generated.read_text(encoding="utf-8")) if args.generated else None
            load(connection, generated=generated)
