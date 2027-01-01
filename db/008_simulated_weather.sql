-- The hosted sample shows simulated weather, so it must not credit a real weather service.
BEGIN;

ALTER TABLE geo.instance ADD COLUMN simulated_weather boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION geo.weather_credit() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT CASE WHEN (SELECT simulated_weather FROM geo.instance)
        THEN '{"text":"Simulated weather. Do not use for field decisions","url":null,"licence":null}'::jsonb
        ELSE '{"text":"Weather data by Open-Meteo.com","url":"https://open-meteo.com/","licence":"CC BY 4.0"}'::jsonb
    END || jsonb_build_object('saved_at',(SELECT max(saved_at) FROM geo.weather_hour))
$$;

COMMIT;
