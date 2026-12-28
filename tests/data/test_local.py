import hashlib
import json
import unittest
from collections import Counter
from pathlib import Path

from pipeline.generate import generate
from integrations.weedlinks import sync


class LocalTests(unittest.TestCase):
    def test_generation(self):
        first = generate()
        self.assertEqual(first, generate())
        self.assertEqual(len(first["site"]), 240)
        self.assertEqual(len(first["work_order"]), 1200)
        for table in ("work_order_species", "work_order_task"):
            counts = Counter(row[0] for row in first[table])
            self.assertEqual(len(counts), 1200)
            self.assertTrue(all(1 <= count <= 3 for count in counts.values()))

    def test_public_data(self):
        directory = Path("data/public")
        manifest = json.loads((directory / "manifest.json").read_text())
        self.assertEqual(set(manifest), {"councils.geojson", "sightings.json"})
        for name, entry in manifest.items():
            raw = (directory / name).read_bytes()
            self.assertEqual(hashlib.sha256(raw).hexdigest(), entry["sha256"])
            self.assertNotIn(b'"observer', raw.lower())
        councils = json.loads((directory / "councils.geojson").read_text())["features"]
        self.assertEqual(len(councils), 31)
        self.assertLess((directory / "councils.geojson").stat().st_size, 2_000_000)
        rows = json.loads((directory / "sightings.json").read_text())
        self.assertTrue(rows)
        self.assertTrue(all(row["licence"] in {"CC-BY", "CC0"} for row in rows))
        self.assertLessEqual(max(Counter(row["species_code"] for row in rows).values()), 600)
