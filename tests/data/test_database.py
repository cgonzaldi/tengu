"""Run against the dedicated Compose stack with TENGU_DATA_TEST=1."""
from datetime import date, datetime, timedelta
import os
import unittest
from zoneinfo import ZoneInfo

import httpx
import jwt
import psycopg

from pipeline.generate import generate
from pipeline.forecast import save as save_forecast
from pipeline.load import load, prepare_company
from pipeline.simulated_weather import save as save_simulated
from tools.issue_token import issue

TABLES = (
    "geo.lga", "geo.species", "geo.sighting", "geo.site", "geo.work_order",
    "geo.work_order_species", "geo.work_order_task", "geo.work_log",
    "geo.work_log_species", "geo.chemical_use", "geo.instance", "geo.weather_hour", "geo.day_rule",
    "geo.forecast", "geo.forecast_accuracy", "auth.partner_token",
)
PROPERTIES = {
    "councils_geojson": "lga_code lga_name sightings orders open_orders sites gap",
    "sightings_geojson": "sighting_id species_code common_name observed_on lga_code lga_name provider licence source_url",
    "work_orders_geojson": "order_id site_name asset_type lga_code lga_name scheduled_on month order_type status species tasks description operator "
                           "site_id project_id due_on requested_hours frequency_months techniques location_source client_id hours",
    "work_logs_geojson": "log_id order_id worked_on month activity activity_name people hours note site_id client_id site_name asset_type lga_code lga_name species operator",
}

READ_FUNCTIONS = (*PROPERTIES, "summary", "chemicals", "site_detail", "next_work", "next_work_geojson",
                  "weather", "records")
SAMPLE = generate(reference=date(2026, 5, 1))
needs_stack = unittest.skipUnless(os.getenv("TENGU_DATA_TEST") == "1", "requires the dedicated Compose stack")


def empty(db):
    db.execute("""TRUNCATE geo.instance, geo.lga, geo.species, geo.sighting, geo.site, geo.work_order, geo.work_order_species,
                  geo.work_order_task, geo.work_log, geo.work_log_species, geo.chemical_use, geo.weather_hour,
                  geo.forecast, geo.forecast_accuracy""")


class Stack(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = cls.enterClassContext(psycopg.connect(os.environ["DATABASE_URL"], autocommit=True))
        cls.client = cls.enterClassContext(httpx.Client(base_url="http://127.0.0.1:8513"))
        cls.secret = os.environ["PGRST_JWT_SECRET"]
        cls.tokens = {
            role: issue(cls.db, cls.secret, "Data test", role, 1)
            for role in ("tengu_viewer", "tengu_partner", "tengu_company")
        }
        cls.addClassCleanup(cls.db.execute, "UPDATE auth.partner_token SET cancelled_at = now() WHERE cancelled_at IS NULL")

    def request(self, path, token=None, method="GET", **kwargs):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return self.client.request(method, path, headers=headers, **kwargs)


@needs_stack
class DatabaseTests(Stack):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        empty(cls.db)
        load(cls.db, generated=SAMPLE)

    def test_repeat_load_and_containment(self):
        def snapshot():
            return [self.db.execute(
                f"SELECT count(*), md5(string_agg(t::text, ',' ORDER BY t::text)) FROM {table} t"
            ).fetchone() for table in TABLES]
        first = snapshot()
        load(self.db, generated=SAMPLE)
        self.assertEqual(first, snapshot())
        for table in ("site", "sighting"):
            self.assertEqual(self.db.execute(f"""
                SELECT count(*) FROM geo.{table} t JOIN geo.lga l USING (lga_code)
                WHERE NOT ST_Contains(l.geom, t.geom)
            """).fetchone()[0], 0)
        self.assertEqual(self.db.execute("""
            SELECT count(*) FROM geo.work_log g JOIN geo.work_order USING (order_id) JOIN geo.site s USING (site_id)
            JOIN geo.lga l USING (lga_code) WHERE NOT ST_Contains(l.geom, g.geom)
        """).fetchone()[0], 0)

    def test_tokens_and_permissions(self):
        viewer = self.tokens["tengu_viewer"]
        claims = jwt.decode(viewer, self.secret, algorithms=["HS256"])
        unknown = jwt.encode(dict(claims, jti="00000000-0000-0000-0000-000000000000"), self.secret)
        expired = jwt.encode(dict(claims, exp=1), self.secret)
        wrong = jwt.encode(claims, self.secret[::-1])
        wrong_algorithm = jwt.encode(claims, self.secret, algorithm="HS512")
        cancelled = issue(self.db, self.secret, "Cancelled test", "tengu_partner", 1)
        jti = jwt.decode(cancelled, self.secret, algorithms=["HS256"])["jti"]
        self.db.execute("UPDATE auth.partner_token SET cancelled_at = now() WHERE jti = %s", (jti,))
        for token, status in ((None, 401), (expired, 401), (wrong, 401), (wrong_algorithm, 401), (unknown, 403), (cancelled, 403)):
            self.assertEqual(self.request("/rpc/summary", token).status_code, status)
        for role, token in self.tokens.items():
            self.assertEqual(self.request("/rpc/summary", token).status_code, 200)
            for table in TABLES:
                for privilege in ("SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"):
                    self.assertFalse(self.db.execute(
                        "SELECT has_table_privilege(%s,%s,%s)", (role, table, privilege)
                    ).fetchone()[0])
                for method in ("GET", "POST", "PATCH", "PUT", "DELETE"):
                    self.assertTrue(self.request("/" + table.split(".")[1], token, method,
                                                 json={}).is_client_error)
            for name in READ_FUNCTIONS:
                for method in ("POST", "PATCH", "PUT", "DELETE"):
                    self.assertTrue(self.request(f"/rpc/{name}", token, method, json={}).is_client_error)

    def test_api_contract_and_totals(self):
        token = self.tokens["tengu_viewer"]
        for name, keys in PROPERTIES.items():
            response = self.request(f"/rpc/{name}", token)
            response.raise_for_status()
            collection = response.json()
            self.assertEqual(set(collection), {"type", "features"})
            self.assertTrue(collection["features"])
            for feature in collection["features"]:
                self.assertEqual(set(feature["properties"]), set(keys.split()))
        for params in ({}, {"p_from": "2026-01-01"}, {"p_to": "2025-12-31"},
                       {"p_species": "willow"}, {"p_council": "24600"},
                       {"p_species": "unknown"}, {"p_council": "unknown"}):
            values = dict.fromkeys(("p_from", "p_to", "p_species", "p_council"))
            values.update(params)
            summary = self.request("/rpc/summary", token, params=params).json()
            self.assertEqual(set(summary), {"sample_data", "totals", "by_month", "by_status",
                                            "by_species", "by_council", "work_logs",
                                            "data_label", "orders_without_location"})
            self.assertIs(summary["sample_data"], True)
            self.assertEqual({row["status"] for row in summary["by_status"]},
                             {"planned", "in_progress", "completed", "cancelled"})
            for group, keys in {
                "by_month": "month orders sightings",
                "by_status": "status orders",
                "by_species": "species_code common_name botanical_name orders sightings",
                "by_council": "lga_code lga_name orders open_orders sites sightings gap",
            }.items():
                for row in summary[group]:
                    self.assertEqual(set(row), set(keys.split()))
            counts = self.db.execute("""
                WITH f AS (SELECT %(p_from)s::date AS lo, %(p_to)s::date AS hi,
                                  %(p_species)s::text AS sp, %(p_council)s::text AS council)
                SELECT count(*), count(*) FILTER (WHERE status IN ('planned','in_progress')),
                       count(DISTINCT site_id),
                       (SELECT count(*) FROM geo.sighting, f
                        WHERE observed_on BETWEEN coalesce(lo, '-infinity') AND coalesce(hi, 'infinity')
                          AND species_code = coalesce(sp, species_code)
                          AND lga_code = coalesce(council, lga_code))
                FROM geo.work_order w JOIN geo.site USING (site_id), f
                WHERE scheduled_on BETWEEN coalesce(lo, '-infinity') AND coalesce(hi, 'infinity')
                  AND lga_code = coalesce(council, lga_code)
                  AND (sp IS NULL OR EXISTS (SELECT 1 FROM geo.work_order_species x
                       WHERE x.order_id = w.order_id AND x.species_code = sp))
            """, values).fetchone()
            self.assertEqual(summary["totals"], dict(zip(("orders", "open_orders", "sites", "sightings"), counts)))
        self.assertEqual(self.request("/rpc/summary", token, params={"p_from": "invalid"}).status_code, 400)

    def test_summary_species_filter_excludes_other_order_targets(self):
        response = self.request("/rpc/summary", self.tokens["tengu_viewer"],
                                params={"p_species": "willow"})
        response.raise_for_status()
        summary = response.json()
        self.assertEqual([row["species_code"] for row in summary["by_species"]], ["willow"])
        self.assertEqual(summary["by_species"][0]["orders"], summary["totals"]["orders"])
        self.assertEqual(summary["by_species"][0]["sightings"], summary["totals"]["sightings"])

    def test_chemicals_match_the_table(self):
        token = self.tokens["tengu_viewer"]
        for params in ({}, {"p_from": "2026-01-01"}, {"p_council": "24600"}, {"p_species": "willow"}, {"p_site": "S0001"}):
            answer = self.request("/rpc/chemicals", token, params=params).json()
            self.assertEqual(answer["notice"], "Example only, not application advice")
            values = dict.fromkeys(("p_from", "p_council", "p_species", "p_site")) | params
            rows = self.db.execute("""
                SELECT ingredient, count(*), sum(c.mix_l), sum(c.mix_l * c.rate_per_l)
                FROM geo.chemical_use c JOIN geo.work_order w USING (order_id) JOIN geo.site s USING (site_id)
                WHERE (%(p_from)s::date IS NULL OR c.used_on >= %(p_from)s::date)
                  AND (%(p_council)s::text IS NULL OR s.lga_code = %(p_council)s)
                  AND (%(p_site)s::text IS NULL OR s.site_id = %(p_site)s)
                  AND (%(p_species)s::text IS NULL OR w.order_id IN (
                      SELECT order_id FROM geo.work_order_species WHERE species_code = %(p_species)s))
                GROUP BY ingredient
            """, values).fetchall()
            expected = {name: (uses, float(mix), float(product)) for name, uses, mix, product in rows}
            self.assertEqual({r["ingredient"]: (r["uses"], r["mix_l"], r["product_ml"]) for r in answer["by_ingredient"]}, expected)
            for group in ("by_month", "by_site"):
                self.assertAlmostEqual(sum(r["mix_l"] for r in answer[group]), sum(row[1] for row in expected.values()), 2)
        self.assertTrue(expected or params)

    def test_site_detail(self):
        token = self.tokens["tengu_viewer"]
        site = self.db.execute("""
            SELECT site_id FROM geo.chemical_use JOIN geo.work_order USING (order_id) GROUP BY site_id ORDER BY count(*) DESC, site_id
        """).fetchone()[0]
        answer = self.request("/rpc/site_detail", token, params={"p_site": site}).json()
        self.assertEqual(answer["site"]["client_id"], "Cristobal-Eco-Lab")
        orders, hours = self.db.execute("""
            SELECT count(DISTINCT order_id), sum(hours) FROM geo.work_order LEFT JOIN geo.work_log USING (order_id) WHERE site_id = %s
        """, (site,)).fetchone()
        self.assertEqual(len(answer["visits"]), orders)
        self.assertEqual(sum(visit["hours"] for visit in answer["visits"]), float(hours))
        self.assertTrue(answer["species"] and answer["cover"])
        self.assertTrue(any(visit["chemicals"] for visit in answer["visits"]))
        unknown = self.request("/rpc/site_detail", token, params={"p_site": "unknown"}).json()
        self.assertIsNone(unknown["site"])
        self.assertEqual((unknown["visits"], unknown["species"], unknown["cover"]), ([], [], []))

    def test_sample_refuses_company_data(self):
        reply = self.request("/rpc/import_data", self.tokens["tengu_company"], "POST", json={"sites": []})
        self.assertEqual(reply.status_code, 409)
        with self.assertRaises(SystemExit):
            prepare_company(self.db, "Company data")


BATCH = {
    "sites": [
        {"site_id": "A", "site_name": "Site A", "client_id": "C1", "longitude": 144.9631, "latitude": -37.8136},
        {"site_id": "B", "site_name": "Site B", "client_id": "C2", "council": "Knox"},
    ],
    "orders": [
        {"order_id": "O1", "site_id": "A", "order_type": "planned_maintenance", "status": "completed", "scheduled_on": "2026-03-01",
         "due_on": "2026-03-31", "requested_hours": 12.5, "frequency_months": 3, "project_id": "P1", "requested": ["spray", "brushcutting"],
         "techniques": ["chemical_spray"], "species": ["Rubus fruticosus", "Rubus  fruticosus agg.", "Acer negundo"], "location_source": "site"},
        {"order_id": "O2", "site_id": "B", "order_type": "capital_works", "status": "planned", "scheduled_on": "2026-06-01"},
    ],
    "logs": [{"log_id": "L1", "order_id": "O1", "worked_on": "2026-03-04", "activity": "chemical_spray", "people": 2, "hours": 9.25,
              "species": [{"name": "Acer negundo", "cover_pct": 12.5}]},
             {"log_id": "L2", "order_id": "O2", "worked_on": "2026-03-05", "activity": "site_maintenance", "people": 3, "hours": 21}],
    "chemicals": [{"use_id": "U1", "order_id": "O1", "log_id": "L1", "used_on": "2026-03-04", "ingredient": "metsulfuron-methyl",
                   "mix_l": 50, "rate_per_l": 0.1, "rate_unit": "g"}],
}


@needs_stack
class CompanyTests(Stack):
    def setUp(self):
        empty(self.db)
        prepare_company(self.db, "Private data, do not share")

    def send(self, batch, role="tengu_company"):
        return self.request("/rpc/import_data", self.tokens[role], "POST", json=batch)

    def counts(self):
        return [self.db.execute(f"SELECT count(*), md5(string_agg(t::text, ',' ORDER BY t::text)) FROM {table} t").fetchone()
                for table in TABLES if table != "auth.partner_token"]

    def test_import_and_read_back(self):
        reply = self.send(BATCH)
        self.assertEqual(reply.status_code, 200, reply.text)
        self.assertEqual(reply.json()["orders"], {"added": 2, "replaced": 0})
        viewer = self.tokens["tengu_viewer"]
        summary = self.request("/rpc/summary", viewer).json()
        self.assertIs(summary["sample_data"], False)
        self.assertEqual(summary["data_label"], "Private data, do not share")
        self.assertEqual((summary["totals"]["orders"], summary["orders_without_location"], summary["work_logs"]["hours"]), (2, 1, 30.25))
        orders = self.request("/rpc/work_orders_geojson", viewer).json()["features"]
        self.assertEqual([f["properties"]["order_id"] for f in orders], ["O1"])
        self.assertEqual(orders[0]["geometry"]["coordinates"], [144.9631, -37.8136])
        self.assertEqual(orders[0]["properties"]["operator"], "Data test")
        self.assertEqual(orders[0]["properties"]["species"], "Acer negundo, Blackberry")
        self.assertEqual(len(self.request("/rpc/work_logs_geojson", viewer).json()["features"]), 1)
        detail = self.request("/rpc/site_detail", viewer, params={"p_site": "A"}).json()
        self.assertEqual(detail["visits"][0]["chemicals"], [
            {"ingredient": "metsulfuron-methyl", "mix_l": 50, "product_amount": 5, "rate_unit": "g"}])
        self.assertEqual(detail["cover"][0]["cover_pct"], 12.5)
        self.assertEqual(self.request("/rpc/site_detail", viewer, params={"p_site": "B"}).json()["site"]["lga_name"], "Knox")
        self.assertEqual(self.request("/rpc/chemicals", viewer).json()["notice"], "Not application advice")

    def test_sending_twice_changes_nothing(self):
        self.send(BATCH).raise_for_status()
        before = self.counts()
        reply = self.send(BATCH).json()
        self.assertEqual({part: result["added"] for part, result in reply.items()}, dict.fromkeys(BATCH, 0))
        self.assertEqual(self.counts(), before)
        prepare_company(self.db, "Private data, do not share")
        self.assertEqual(self.counts(), before)

    def test_one_error_refuses_the_batch(self):
        before = self.counts()
        good = BATCH["orders"][0]
        for change, words in (
            ({"orders": [good, dict(good, order_id="O9", site_id="missing")]}, ("orders row 2", "missing")),
            ({"orders": [dict(good, scheduled_on="yesterday")]}, ("orders row 1", "date")),
            ({"orders": [dict(good, scheduled_on="01/02/2026")]}, ("orders row 1", "YYYY-MM-DD")),
            ({"orders": [dict(good, scheduled_on=None)]}, ("orders row 1", "scheduled_on")),
            ({"orders": [dict(good, hours=3)]}, ("orders row 1", "unknown field: hours")),
            ({"orders": [dict(good, techniques=["magic"])]}, ("orders row 1", "techniques")),
            ({"orders": {"order_id": "O1"}}, ("orders", "must be a list")),
            ({"sites": [dict(BATCH["sites"][0], latitude=144.9, longitude=-37.8)]}, ("sites row 1", "longitude and latitude")),
            ({"sites": [dict(BATCH["sites"][1], council="Atlantis")]}, ("sites row 1", "Atlantis")),
            ({"logs": [dict(BATCH["logs"][0], hours=0)]}, ("logs row 1", "hours")),
            ({"complete_until": "soon"}, ("body", "YYYY-MM-DD")),
            ({"works": []}, ("body", "unknown field: works")),
        ):
            reply = self.send(BATCH | change if "works" not in change else change)
            self.assertEqual(reply.status_code, 400, change)
            for word in words:
                self.assertIn(word, reply.json()["message"])
            self.assertEqual(self.counts(), before, change)

    def test_only_the_company_can_send(self):
        for role in ("tengu_viewer", "tengu_partner"):
            self.assertTrue(self.send(BATCH, role).is_client_error)
        self.assertEqual(self.client.post("/rpc/import_data", json=BATCH).status_code, 401)
        company = self.tokens["tengu_company"]
        for method in ("GET", "PUT", "PATCH", "DELETE"):
            self.assertTrue(self.request("/rpc/import_data", company, method).is_client_error)
        self.assertTrue(self.request("/rpc/summary", company, "POST", json={}).is_client_error)
        self.assertEqual(self.db.execute("SELECT count(*) FROM geo.site").fetchone()[0], 0)

    def test_one_company_token_at_a_time(self):
        with self.assertRaisesRegex(ValueError, "already active"):
            issue(self.db, self.secret, "Second", "tengu_company", 1)
        with self.assertRaises(psycopg.errors.UniqueViolation):
            self.db.execute("""INSERT INTO auth.partner_token (jti,partner,role,issued_at,expires_at)
                               VALUES (gen_random_uuid(),'Second','tengu_company',now(),now() + interval '1 day')""")

    def test_company_data_is_never_replaced_by_the_sample(self):
        self.send(BATCH).raise_for_status()
        before = self.counts()
        with self.assertRaises(SystemExit):
            load(self.db, generated=SAMPLE)
        self.assertEqual(self.counts(), before)


class NextWorkTests(CompanyTests):
    """Hand-made cases: a site with a steady past, and weather that is good, windy, wet or missing."""
    __test__ = True

    def setUp(self):
        super().setUp()
        self.today = datetime.now(ZoneInfo("Australia/Melbourne")).date()

    def visits(self, last, count=4, gap=30, technique="chemical_spray", site="A"):
        orders, logs = [], []
        for number in range(count):
            day = (self.today - timedelta(days=last + gap * number)).isoformat()
            name = f"{site}{number}"
            orders.append({"order_id": name, "site_id": site, "project_id": "P1", "order_type": "planned_maintenance", "status": "completed",
                           "scheduled_on": day, "frequency_months": 1, "techniques": [technique], "species": ["Acer negundo"]})
            logs.append({"log_id": name, "order_id": name, "worked_on": day, "activity": technique, "people": 2, "hours": 10 + number})
        return {"sites": BATCH["sites"], "orders": orders, "logs": logs}

    def weather(self, bad_days=0, **bad):
        """Fourteen fine days. The first ones can be bad."""
        start = datetime.combine(self.today, datetime.min.time(), ZoneInfo("Australia/Melbourne"))
        code = self.db.execute("SELECT lga_code FROM geo.site WHERE site_id = 'A'").fetchone()[0]
        fine = {"temperature_c": 20, "rain_mm": 0, "wind_kmh": 8, "gust_kmh": 15}
        with self.db.cursor() as cur:
            cur.executemany("""INSERT INTO geo.weather_hour (lga_code,starts_at,temperature_c,rain_mm,rain_chance,wind_kmh,gust_kmh)
                               VALUES (%(code)s,%(at)s,%(temperature_c)s,%(rain_mm)s,0,%(wind_kmh)s,%(gust_kmh)s)""",
                            [fine | (bad if hour < bad_days * 24 else {}) | {"code": code, "at": start + timedelta(hours=hour)} for hour in range(14 * 24)])

    def next(self, batch):
        self.send(batch).raise_for_status()
        save_forecast(self.db)
        answer = self.request("/rpc/next_work", self.tokens["tengu_viewer"])
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()

    def test_forecast_follows_the_past(self):
        answer = self.next(self.visits(last=10))
        item, = answer["items"]
        self.assertEqual((item["basis"], item["state"], item["visits"]), ("forecast", "coming", 4))
        self.assertEqual(item["next_on"], (self.today + timedelta(days=20)).isoformat())
        self.assertEqual(item["hours"], 11.5)
        self.assertEqual([s["botanical_name"] for s in item["species"]], ["Acer negundo"])
        self.assertEqual([t["code"] for t in item["techniques"]], ["chemical_spray"])
        self.assertEqual({row["output"]: row["method"] for row in answer["accuracy"]},
                         dict.fromkeys(("gap", "hours", "mix", "species", "techniques"), "simple"))
        self.assertEqual(item["day_reason"], "No weather forecast for this site.")

    def test_windy_days_are_skipped(self):
        batch = self.visits(last=30)
        self.send(batch).raise_for_status()
        self.weather(bad_days=3, wind_kmh=30)
        item, = self.next(batch)["items"]
        self.assertEqual((item["state"], item["best_day"]), ("due_now", (self.today + timedelta(days=3)).isoformat()))

    def test_no_suitable_day_is_said(self):
        batch = self.visits(last=30)
        self.send(batch).raise_for_status()
        self.weather(bad_days=14, rain_mm=1)
        item, = self.next(batch)["items"]
        self.assertIsNone(item["best_day"])
        self.assertEqual(item["day_reason"], "No suitable day in the weather forecast.")
        days = self.request("/rpc/weather", self.tokens["tengu_viewer"]).json()
        self.assertFalse(any(day["work"]["chemical_spray"]["enough"] for day in days["days"]))
        self.assertTrue(days["days"][1]["work"]["any"]["enough"])
        self.assertEqual(days["credit"]["text"], "Weather data by Open-Meteo.com")

    def test_simulated_weather_is_for_the_sample_only(self):
        with self.assertRaises(SystemExit):
            save_simulated(self.db)
        empty(self.db)
        load(self.db, generated=SAMPLE)
        self.assertEqual(save_simulated(self.db), 336 * self.db.execute("SELECT count(*) FROM geo.lga").fetchone()[0])
        credit = self.request("/rpc/weather", self.tokens["tengu_viewer"]).json()["credit"]
        self.assertTrue(credit["text"].startswith("Simulated weather"))
        self.assertIsNone(credit["url"])

    def test_rain_after_spraying_counts(self):
        batch = self.visits(last=30)
        self.send(batch).raise_for_status()
        self.weather()
        noon = datetime.combine(self.today + timedelta(days=1), datetime.min.time(), ZoneInfo("Australia/Melbourne")) + timedelta(hours=12)
        self.db.execute("UPDATE geo.weather_hour SET rain_mm = 5 WHERE starts_at = %s", (noon,))
        good = self.db.execute("SELECT good_hours FROM geo.good_hours() WHERE technique = 'chemical_spray' AND day = %s", (noon.date(),)).fetchone()[0]
        self.assertEqual(good, 5)  # 7 am, and 1 pm to 4 pm: the four hours before noon and noon itself are lost
        self.db.execute("DELETE FROM geo.weather_hour WHERE starts_at = %s", (noon,))
        good = self.db.execute("SELECT good_hours FROM geo.good_hours() WHERE technique = 'chemical_spray' AND day = %s", (noon.date(),)).fetchone()[0]
        self.assertEqual(good, 5)  # an hour nobody knows is not a dry one

    def test_open_order_sets_the_date(self):
        batch = self.visits(last=30)
        order = {"order_id": "NEW", "site_id": "A", "project_id": "P1", "order_type": "planned_maintenance", "status": "planned",
                 "scheduled_on": (self.today - timedelta(days=20)).isoformat(), "due_on": (self.today - timedelta(days=2)).isoformat(), "requested_hours": 7}
        old = order | {"order_id": "OLD", "site_id": "B", "scheduled_on": "2020-01-01", "due_on": "2020-02-01"}
        batch["orders"] += [order, old]
        item, = self.next(batch)["items"]
        self.assertEqual((item["order_id"], item["basis"], item["state"], item["requested_hours"]), ("NEW", "order", "overdue", 7))
        self.assertEqual(item["species"][0]["chance"], 1)

        # The order's own words come before what is usual. Work that has started stays until the order is finished.
        order |= {"techniques": ["cut_and_paint"], "species": ["Salix spp."], "status": "in_progress"}
        batch["orders"][-2] = order
        batch["logs"].append(batch["logs"][0] | {"log_id": "NEW", "order_id": "NEW", "activity": "support"})
        item, = self.next(batch)["items"]
        self.assertEqual((item["order_id"], item["techniques"]), ("NEW", [{"code": "cut_and_paint", "chance": None}]))
        self.assertEqual([(s["botanical_name"], s["chance"]) for s in item["species"]], [("Salix spp.", None)])
        self.assertIn("Work on it has started", item["why"])

    def test_new_spray_order_uses_the_spray_limits(self):
        order = {"order_id": "NEW", "site_id": "A", "project_id": "P1", "order_type": "planned_maintenance", "status": "planned",
                 "scheduled_on": self.today.isoformat(), "techniques": ["chemical_spray"]}
        batch = {"sites": BATCH["sites"], "orders": [order]}
        self.send(batch).raise_for_status()
        self.weather(bad_days=3, wind_kmh=30)  # fine for other work, too windy to spray
        item, = self.next(batch)["items"]
        self.assertEqual(item["best_day"], (self.today + timedelta(days=3)).isoformat())

    def test_panel_functions_count_what_the_map_cannot_show(self):
        batch = self.visits(last=30)
        lost = {"site_id": "LOST", "site_name": "Lost site", "client_id": "C1"}
        batch["sites"] = [*batch["sites"], lost]
        batch["orders"].append(batch["orders"][0] | {"order_id": "L0", "site_id": "LOST", "project_id": "P9"})
        batch["logs"].append(batch["logs"][0] | {"log_id": "L0", "order_id": "L0", "hours": 5})
        use = {"order_id": "A0", "used_on": batch["logs"][0]["worked_on"], "mix_l": 40}
        batch["chemicals"] = [use | {"use_id": "1", "ingredient": "glyphosate"}, use | {"use_id": "2", "ingredient": "marker dye", "mix_l": 30}]
        self.assertEqual({item["site_id"] for item in self.next(batch)["items"]}, {"A", "LOST"})
        token = self.tokens["tengu_viewer"]
        records = self.request("/rpc/records", token).json()
        self.assertEqual(sum(log["hours"] for log in records["logs"]), 10 + 11 + 12 + 13 + 5)
        orders = {order["order_id"]: order for order in records["orders"]}
        self.assertEqual((orders["A0"]["mix_l"], orders["A1"]["mix_l"]), (40, 0))  # one tank, not 70 litres
        self.assertIsNone({site["site_id"]: site for site in records["sites"]}["LOST"]["longitude"])
        features = self.request("/rpc/next_work_geojson", token).json()["features"]
        self.assertEqual([(f["properties"]["site_id"], f["properties"]["group"]) for f in features], [("A", "Due or overdue")])

    def test_long_silence_is_not_overdue_work(self):
        item, = self.next(self.visits(last=700))["items"]
        self.assertEqual((item["state"], item["best_day"]), ("may_have_ended", None))


for name in [name for name in dir(CompanyTests) if name.startswith("test_")]:
    setattr(NextWorkTests, name, None)  # the parent's own tests run once, in the parent
