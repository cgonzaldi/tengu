"""Refresh the optional Weedlinks species metadata."""
import httpx


def sync(connection, url, token):
    if not url or not token:
        return
    response = httpx.get(f"{url.rstrip('/')}/partner/species",
                         headers={"Authorization": f"Bearer {token}"}, timeout=20)
    response.raise_for_status()
    items = response.json()["items"]
    if not isinstance(items, list):
        raise ValueError("Weedlinks items must be an array")
    with connection.transaction(), connection.cursor() as cur:
        known = {row[0] for row in cur.execute("SELECT botanical_name FROM geo.species")}
        rows = []
        for item in items:
            botanical = item["botanical_name"]
            if not isinstance(botanical, str):
                raise ValueError("Invalid Weedlinks botanical name")
            if botanical not in known:
                continue
            common = item["common_name"]
            status = item["weed_status"]
            if not isinstance(common, str) or (status is not None and not isinstance(status, str)):
                raise ValueError("Invalid Weedlinks common name or weed status")
            rows.append((common, status, botanical))
        cur.executemany("""
            UPDATE geo.species SET common_name = %s, weed_status = %s, source = 'weedlinks'
            WHERE botanical_name = %s
        """, rows)
