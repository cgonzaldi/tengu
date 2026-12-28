"""Run against the dedicated Compose stack with TENGU_DATA_TEST=1."""
import os
import unittest

import httpx
import jwt
import psycopg

from pipeline.load import load
from tools.issue_token import issue

TABLES = (
    "geo.lga", "geo.species", "geo.sighting", "geo.site", "geo.work_order",
    "geo.work_order_species", "geo.work_order_task", "geo.work_log", "auth.partner_token",
)
PROPERTIES = {
    "councils_geojson": "lga_code lga_name sightings orders open_orders sites gap",
    "sightings_geojson": "sighting_id species_code common_name observed_on lga_code lga_name provider licence source_url",
    "work_orders_geojson": "order_id site_name asset_type lga_code lga_name scheduled_on month order_type status species tasks description operator",
    "work_logs_geojson": "log_id order_id worked_on month activity activity_name people hours note site_id client site_name asset_type lga_code lga_name species operator",
}


@unittest.skipUnless(os.getenv("TENGU_DATA_TEST") == "1", "requires the dedicated Compose stack")
class DatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = cls.enterClassContext(psycopg.connect(os.environ["DATABASE_URL"], autocommit=True))
        cls.client = cls.enterClassContext(httpx.Client(base_url="http://127.0.0.1:8513"))
        cls.secret = os.environ["PGRST_JWT_SECRET"]
        cls.tokens = {
            role: issue(cls.db, cls.secret, "Data test", role, 1)
            for role in ("tengu_viewer", "tengu_partner")
        }
        load(cls.db)

    def request(self, path, token=None, method="GET", **kwargs):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        return self.client.request(method, path, headers=headers, **kwargs)

    def test_repeat_load_and_containment(self):
        def snapshot():
            return [self.db.execute(
                f"SELECT count(*), md5(string_agg(t::text, ',' ORDER BY t::text)) FROM {table} t"
            ).fetchone() for table in TABLES]
        first = snapshot()
        load(self.db)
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
            for name in (*PROPERTIES, "summary"):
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
                                            "by_species", "by_council", "work_logs"})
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
