import hashlib
import json
import unittest
from collections import Counter
from pathlib import Path

import httpx

from pipeline.generate import NOTES, REFERENCE, TASKS, generate
from integrations.weedlinks import sync


class LocalTests(unittest.TestCase):
    def test_generation(self):
        first = generate()
        self.assertEqual(first, generate())
        self.assertEqual(len(first["site"]), 240)
        self.assertEqual({row[5] for row in first["site"]}, {"Cristobal-Eco-Lab"})
        self.assertEqual(len(first["work_order"]), 1200)
        for table in ("work_order_species", "work_order_task"):
            counts = Counter(row[0] for row in first[table])
            self.assertEqual(len(counts), 1200)
            self.assertTrue(all(1 <= count <= 3 for count in counts.values()))

    def test_work_logs(self):
        sample = generate()
        status = {row[0]: row[5] for row in sample["work_order"]}
        scheduled = {row[0]: row[4] for row in sample["work_order"]}
        planned = {(row[0], TASKS[row[2]][1]) for row in sample["work_order_task"]}
        logs = sample["work_log"]
        self.assertEqual(len({row[0] for row in logs}), len(logs))
        self.assertEqual({row[3] for row in logs}, {activity for _, activity in TASKS.values()})
        for _, order_id, worked, activity, people, hours, note, _, _ in logs:
            self.assertIn(status[order_id], {"in_progress", "completed"})
            self.assertIn((order_id, activity), planned)
            self.assertTrue(scheduled[order_id] <= worked <= REFERENCE.isoformat())
            self.assertLessEqual(hours, people * 7.5)
            self.assertIn(note, NOTES[activity])
        hours = Counter()
        for row in logs:
            hours[row[3]] += row[5]
        self.assertEqual(hours.most_common(1)[0][0], "chemical_spray")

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

    def test_weedlinks_fake_server(self):
        from contextlib import contextmanager
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from threading import Thread

        state = {"Lycium ferocissimum": ("African boxthorn", None, "tengu")}
        payload = {"items": [
            {"botanical_name": "Lycium ferocissimum", "common_name": "Boxthorn",
             "weed_status": "Regionally controlled", "extra": "ignored"},
            {"botanical_name": "Unknown", "common_name": {"ignored": True}},
        ]}

        class Handler(BaseHTTPRequestHandler):
            status = 200

            def do_GET(self):
                status = self.status if self.path == "/partner/species" and self.headers.get(
                    "Authorization"
                ) == "Bearer fixture" else 401
                self.send_response(status)
                self.end_headers()
                self.wfile.write(json.dumps(payload).encode())

            def log_message(self, *args):
                pass

        class Connection:
            fail = False

            @contextmanager
            def transaction(self):
                original = state.copy()
                try:
                    yield
                except Exception:
                    state.clear()
                    state.update(original)
                    raise

            @contextmanager
            def cursor(self):
                yield self

            def execute(self, sql):
                return [(botanical,) for botanical in state]

            def executemany(self, sql, rows):
                for common, status, botanical in rows:
                    if botanical in state:
                        state[botanical] = (common, status, "weedlinks")
                        if self.fail:
                            raise RuntimeError("Simulated database error")

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            worker = Thread(target=server.serve_forever)
            worker.start()
            try:
                url = f"http://127.0.0.1:{server.server_port}"
                connection = Connection()
                sync(connection, url, "fixture")
                expected = {"Lycium ferocissimum": ("Boxthorn", "Regionally controlled", "weedlinks")}
                self.assertEqual(state, expected)
                payload["items"][0]["common_name"] = "Changed"
                Handler.status = 500
                with self.assertRaises(httpx.HTTPStatusError):
                    sync(connection, url, "fixture")
                self.assertEqual(state, expected)
                Handler.status = 200
                connection.fail = True
                with self.assertRaises(RuntimeError):
                    sync(connection, url, "fixture")
                self.assertEqual(state, expected)
            finally:
                server.shutdown()
                worker.join()

    def test_blackberry_contains_only_approved_rubus(self):
        from pipeline.fetch import BLACKBERRY_NAMES

        rows = json.loads(Path("data/public/sightings.json").read_text())
        blackberry = [row for row in rows if row["species_code"] == "blackberry"]
        self.assertGreater(len(blackberry), 11)
        names = {row["source_taxon"] for row in blackberry}
        self.assertIn("Rubus anglocandicans", names)
        self.assertNotIn("Rubus parvifolius", names)
        self.assertNotIn("Rubus parvifolius", BLACKBERRY_NAMES)
        self.assertLessEqual(names, set(BLACKBERRY_NAMES))
