import hashlib
import json
import unittest
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx

from pipeline.generate import NOTES, TASKS, generate
from integrations.weedlinks import sync

TODAY = date(2026, 5, 1)


class LocalTests(unittest.TestCase):
    def test_generation(self):
        first = generate(reference=TODAY)
        self.assertEqual(first, generate(reference=TODAY))
        self.assertEqual(len(first["site"]), 240)
        self.assertEqual({row[5] for row in first["site"]}, {"Cristobal-Eco-Lab"})
        orders = first["work_order"]
        for table in ("work_order_species", "work_order_task"):
            counts = Counter(row[0] for row in first[table])
            self.assertEqual(len(counts), len(orders))
            self.assertTrue(all(1 <= count <= 3 for count in counts.values()))
        # Every site repeats: visits behind it and one still to come.
        ahead = Counter(row[1] for row in orders if row[4] > TODAY.isoformat())
        behind = Counter(row[1] for row in orders if row[4] <= TODAY.isoformat())
        self.assertGreater(len(ahead), 220)
        self.assertTrue(all(behind[row[0]] >= 2 for row in first["site"]))

    def test_sample_follows_the_date(self):
        later = generate(reference=date(2027, 11, 5))
        self.assertEqual(max(row[2] for row in later["work_log"])[:7], "2027-11")
        self.assertTrue(all(row[2] <= "2027-11-05" for row in later["work_log"]))

    def test_work_logs(self):
        sample = generate(reference=TODAY)
        status = {row[0]: row[5] for row in sample["work_order"]}
        scheduled = {row[0]: row[4] for row in sample["work_order"]}
        planned = {(row[0], TASKS[row[2]][1]) for row in sample["work_order_task"]}
        logs = sample["work_log"]
        self.assertEqual(len({row[0] for row in logs}), len(logs))
        self.assertEqual({row[3] for row in logs}, {activity for _, activity in TASKS.values()})
        for _, order_id, worked, activity, people, hours, note, _, _ in logs:
            self.assertIn(status[order_id], {"in_progress", "completed"})
            self.assertIn((order_id, activity), planned)
            self.assertTrue(scheduled[order_id] <= worked <= TODAY.isoformat())
            self.assertLessEqual(hours, people * 7.5)
            self.assertIn(note, NOTES[activity])
        hours = Counter()
        for row in logs:
            hours[row[3]] += row[5]
        self.assertEqual(hours.most_common(1)[0][0], "chemical_spray")
        sprayed = {row[0] for row in logs if row[3] in ("chemical_spray", "cut_and_paint")}
        self.assertEqual({row[2] for row in sample["chemical_use"]}, sprayed)
        self.assertEqual({row[0] for row in sample["work_log_species"]}, {row[0] for row in logs})
        self.assertTrue(all(0 <= row[2] <= 90 for row in sample["work_log_species"]))

    def test_forecast_uses_the_model_only_when_it_is_clearly_better(self):
        import random
        from datetime import timedelta
        from pipeline.forecast import make

        def series(learnable):
            rng, result = random.Random(1), {}
            for number in range(60):
                day, visits = date(2022, 1, 1) + timedelta(days=number), []
                for visit in range(20):
                    # Learnable: hours swing with the season, which no simple rule can follow.
                    hours = (40 if day.month in (11, 12, 1, 2, 3) else 4) + rng.random() if learnable else 10 + rng.random()
                    visits.append({"day": day, "months": 3, "hours": hours, "mix": 0.0, "species": {"a"}, "techniques": {"x"}, "asked": set(),
                                   "days": [(day, {"hours": hours, "mix": 0.0, "techniques": {"x"}})]})
                    day += timedelta(days=90)
                result[f"S{number}", ""] = visits
            return result
        end = date(2026, 11, 1)
        verdicts, forecasts, _ = make(series(True), end)
        self.assertEqual(verdicts["hours"]["method"], "model")
        self.assertLess(verdicts["hours"]["model_error"], verdicts["hours"]["simple_error"])
        self.assertEqual(verdicts["gap"]["method"], "simple")
        self.assertEqual(len(forecasts), 60)
        verdicts, forecasts, _ = make(series(False), end)
        self.assertEqual({v["method"] for v in verdicts.values()}, {"simple"})
        self.assertTrue(all((f["next_on"] - f["last_on"]).days == 90 for f in forecasts))

    def test_forecast_does_not_see_later_work(self):
        from datetime import timedelta
        from pipeline.forecast import TEST_DAYS, examples, judge, totals

        def visit(*parts):
            row = {"months": 5, "species": {"a"}, "asked": set(), "day": parts[0][0],
                   "days": [(day, {"hours": hours, "mix": 0.0, "techniques": {name}}) for day, hours, name in parts]}
            return row | totals(row)
        series = {("S", ""): [visit((date(2026, 1, 1), 2, "x"), (date(2026, 6, 2), 10, "late")), visit((date(2026, 6, 1), 4, "x"))]}
        found, = examples(series, date(2026, 12, 1))
        self.assertEqual(found["rules"]["hours"]["last"], 2)
        self.assertEqual(set(found["labels"]["techniques"]), {"x"})
        self.assertEqual(series["S", ""][0]["hours"], 12)

        # No visits in the months that choose the threshold: the simple rule is used, and nothing breaks.
        test_from = date(2026, 6, 1)
        early = [visit((test_from - timedelta(days=TEST_DAYS + 400 - n), 2, "x" if n % 2 else "y")) for n in range(230)]
        late = [visit((test_from + timedelta(days=n), 2, "x")) for n in range(60)]
        rows = examples({("S", ""): early + late}, date(2026, 12, 1))
        self.assertEqual(judge(rows, "techniques", test_from)["method"], "simple")

    def test_weather_from_a_fake_server(self):
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from threading import Thread
        from unittest import mock
        from pipeline import weather

        asked = []

        class Handler(BaseHTTPRequestHandler):
            status = 200

            def do_GET(self):
                asked.append(self.path)
                self.send_response(self.status)
                self.end_headers()
                hour = {name: [1.5, None] for name in weather.HOURLY.split(",")} | {"time": [1798500000, 1798503600]}
                self.wfile.write(json.dumps([{"hourly": hour}] * 2).encode())

            def log_message(self, *args):
                pass

        places = [("1", -37.81, 144.96), ("2", -38.1, 145.2)]
        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server, httpx.Client() as client:
            Thread(target=server.serve_forever, daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/v1/forecast"
            with mock.patch.dict("os.environ", {"OPEN_METEO_FORECAST_URL": url, "OPEN_METEO_API_KEY": "secret-key"}), \
                    mock.patch.object(weather, "centres", return_value=places):
                connection = mock.MagicMock()
                self.assertEqual(weather.save_forecast(connection, client), 2)
                self.assertEqual(connection.cursor().__enter__().execute.call_args.args[1], (["1", "2"],))
                with mock.patch.object(weather, "call", return_value=[
                        {"hourly": {name: [value] for name in weather.HOURLY.split(",")} | {"time": [1798500000]}} for value in (1.5, None)]):
                    self.assertEqual(weather.save_forecast(connection, client), 1)
                self.assertEqual(connection.cursor().__enter__().execute.call_args.args[1], (["1"],))  # council 2 keeps what it had
                sent = parse_qs(urlsplit(asked[0]).query)
                self.assertEqual(set(sent), {"latitude", "longitude", "hourly", "forecast_days", "timeformat", "timezone", "apikey"})
                Handler.status = 500
                connection = mock.MagicMock()
                with self.assertRaises(RuntimeError) as failure:
                    weather.save_forecast(connection, client)
                self.assertNotIn("secret-key", str(failure.exception))
                connection.transaction.assert_not_called()
            server.shutdown()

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
