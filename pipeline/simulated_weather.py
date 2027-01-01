"""Invented weather for the sample: 14 days from today for each council. No weather service is called."""
import os

import psycopg


def save(connection):
    with connection.transaction(), connection.cursor() as cur:
        cur.execute("UPDATE geo.instance SET simulated_weather = true WHERE sample_data")
        if not cur.rowcount:
            raise SystemExit("Simulated weather is for the sample only. Nothing changed.")
        cur.execute("DELETE FROM geo.weather_hour")
        # One rainy hour in every seven, a warm afternoon and light wind, so some days suit each type of work.
        cur.execute("""
            INSERT INTO geo.weather_hour (lga_code,starts_at,temperature_c,rain_mm,rain_chance,wind_kmh,gust_kmh)
            SELECT lga_code, stamp AT TIME ZONE 'Australia/Melbourne',
                   17 + 6 * sin((extract(hour FROM stamp)-9)*pi()/12),
                   CASE WHEN n%7=2 THEN 1 ELSE 0 END, CASE WHEN n%7=2 THEN 85 ELSE 10 END, 4+n%12, 9+n%18
            FROM geo.lga CROSS JOIN generate_series(0,335) AS h(n)
            CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE 'Australia/Melbourne')::date + n*interval '1 hour' AS stamp) s
            ON CONFLICT DO NOTHING
        """)
        return cur.rowcount


if __name__ == "__main__":
    with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
        print(save(connection), "hours of simulated weather saved")
