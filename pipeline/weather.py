"""The weather forecast for each council, from Open-Meteo. Data: CC BY 4.0, Open-Meteo.com.

Only council centre points are sent. The free service is for non-commercial use: a company needs its own plan,
set with OPEN_METEO_FORECAST_URL and OPEN_METEO_API_KEY.
"""
from datetime import UTC, datetime
import os
import time

import httpx
import psycopg

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY = "temperature_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m"
TIMEZONE = "Australia/Melbourne"
FORECAST_DAYS = 14


def centres(connection):
    """One point inside each council, to two decimals (about a kilometre)."""
    return connection.execute("""
        SELECT lga_code, round(ST_Y(p)::numeric,2)::float8, round(ST_X(p)::numeric,2)::float8
        FROM geo.lga l, LATERAL ST_PointOnSurface(geom) p
        ORDER BY lga_code
    """).fetchall()


def call(client, url, places, **params):
    params |= {"latitude": ",".join(str(lat) for _, lat, _ in places), "longitude": ",".join(str(lon) for _, _, lon in places),
               "timezone": TIMEZONE}
    if key := os.environ.get("OPEN_METEO_API_KEY"):
        params["apikey"] = key
    for _ in range(3):
        response = client.get(url, params=params)
        if response.status_code != 429:
            break
        time.sleep(61)  # the free service counts calls by the minute
    if response.is_error:
        # The address is left out of the message, because it can hold the key.
        raise RuntimeError(f"Open-Meteo answered {response.status_code}")
    answer = response.json()
    answer = answer if isinstance(answer, list) else [answer]
    if len(answer) != len(places):
        raise RuntimeError("Open-Meteo answered for a different number of places")
    return answer


def save_forecast(connection, client):
    places = centres(connection)
    answer = call(client, os.environ.get("OPEN_METEO_FORECAST_URL") or FORECAST_URL, places,
                  hourly=HOURLY, forecast_days=FORECAST_DAYS, timeformat="unixtime")
    rows = []
    for (code, _, _), place in zip(places, answer, strict=True):
        hourly = place["hourly"]
        rows += [(code, datetime.fromtimestamp(stamp, UTC), *values) for stamp, *values in
                 zip(hourly["time"], *(hourly[name] for name in HOURLY.split(",")), strict=True) if None not in values[:2]]
    if not rows:
        raise RuntimeError("Open-Meteo sent no hours")
    with connection.transaction(), connection.cursor() as cur:
        # A council with no usable hours in this answer keeps its last forecast.
        cur.execute("DELETE FROM geo.weather_hour WHERE lga_code = ANY(%s)", (sorted({row[0] for row in rows}),))
        cur.executemany("""
            INSERT INTO geo.weather_hour (lga_code,starts_at,temperature_c,rain_mm,rain_chance,wind_kmh,gust_kmh)
            VALUES (%s,%s,%s,%s,%s,%s,%s)
        """, rows)
    return len(rows)


if __name__ == "__main__":
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as connection, httpx.Client(timeout=60) as client:
        print(save_forecast(connection, client), "hours of weather saved")
