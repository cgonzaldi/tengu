-- Weather, day limits and the forecast of the next work. Safe to run once on a database that has 005_decisions.sql.
BEGIN;

CREATE TABLE geo.weather_hour (
    lga_code text REFERENCES geo.lga ON DELETE CASCADE,
    starts_at timestamptz,
    temperature_c real NOT NULL,
    rain_mm real NOT NULL,
    rain_chance real,
    wind_kmh real,
    gust_kmh real,
    saved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lga_code,starts_at)
);

-- Example limits for choosing a day. A qualified person must set them before anyone relies on them.
CREATE TABLE geo.day_rule (
    technique text PRIMARY KEY,
    min_wind_kmh real NOT NULL DEFAULT 0,
    max_wind_kmh real NOT NULL,
    max_gust_kmh real NOT NULL,
    max_rain_mm real NOT NULL,
    dry_hours_after integer NOT NULL DEFAULT 0 CHECK (dry_hours_after IN (0,2,4)),
    max_temperature_c real NOT NULL,
    hours_needed integer NOT NULL CHECK (hours_needed BETWEEN 1 AND 10)
);
INSERT INTO geo.day_rule VALUES
    ('chemical_spray',      3, 15, 25, 0, 4, 28, 4),
    ('spray_and_hand_weed', 3, 15, 25, 0, 4, 28, 4),
    ('cut_and_paint',       0, 25, 40, 0, 2, 32, 4),
    ('woody_weed_control',  0, 25, 40, 0, 2, 32, 4),
    ('any',                 0, 40, 60, 2, 0, 35, 5);

CREATE TABLE geo.forecast (
    site_id text REFERENCES geo.site ON DELETE CASCADE,
    series text,
    visits integer NOT NULL,
    last_on date NOT NULL,
    next_on date NOT NULL,
    hours numeric(8,1) NOT NULL,
    mix_l numeric(10,1) NOT NULL,
    species jsonb NOT NULL,
    techniques jsonb NOT NULL,
    made_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (site_id,series)
);
CREATE TABLE geo.forecast_accuracy (
    output text PRIMARY KEY CHECK (output IN ('gap','hours','mix','species','techniques')),
    unit text NOT NULL,
    method text NOT NULL CHECK (method IN ('model','simple')),
    simple_rule text NOT NULL,
    simple_error real, model_error real, difference_low real, difference_high real, typical_error real,
    records integer NOT NULL,
    test_from date NOT NULL, test_to date NOT NULL
);

CREATE FUNCTION geo.today() RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$ SELECT (now() AT TIME ZONE 'Australia/Melbourne')::date $$;

-- Hours from 7 am to 5 pm inside the limits, for each council, day and technique.
CREATE FUNCTION geo.good_hours() RETURNS TABLE (lga_code text, day date, technique text, good_hours bigint, hours_needed integer)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    WITH h AS (
        SELECT w.*, starts_at AT TIME ZONE 'Australia/Melbourne' AS local_at,
               sum(rain_mm) OVER (PARTITION BY w.lga_code ORDER BY starts_at RANGE BETWEEN '1 hour' FOLLOWING AND '2 hours' FOLLOWING) AS rain_2,
               sum(rain_mm) OVER (PARTITION BY w.lga_code ORDER BY starts_at RANGE BETWEEN '1 hour' FOLLOWING AND '4 hours' FOLLOWING) AS rain_4,
               count(rain_mm) OVER (PARTITION BY w.lga_code ORDER BY starts_at RANGE BETWEEN '1 hour' FOLLOWING AND '2 hours' FOLLOWING) AS known_2,
               count(rain_mm) OVER (PARTITION BY w.lga_code ORDER BY starts_at RANGE BETWEEN '1 hour' FOLLOWING AND '4 hours' FOLLOWING) AS known_4
        FROM geo.weather_hour w
    )
    SELECT h.lga_code, local_at::date, r.technique,
           count(*) FILTER (WHERE starts_at >= now() AND wind_kmh BETWEEN min_wind_kmh AND max_wind_kmh AND gust_kmh <= max_gust_kmh
               AND rain_mm <= max_rain_mm AND temperature_c <= max_temperature_c
               -- Dry afterwards, and every one of those hours is known
               AND CASE WHEN dry_hours_after = 0 THEN true WHEN dry_hours_after = 2 THEN known_2 = 2 AND rain_2 <= 0.2
                        ELSE known_4 = 4 AND rain_4 <= 0.2 END),
           r.hours_needed
    FROM h CROSS JOIN geo.day_rule r
    WHERE extract(hour FROM local_at) BETWEEN 7 AND 16
    GROUP BY h.lga_code, local_at::date, r.technique, r.hours_needed
$$;

CREATE FUNCTION geo.weather_credit() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('text','Weather data by Open-Meteo.com','url','https://open-meteo.com/','licence','CC BY 4.0',
                              'saved_at',(SELECT max(saved_at) FROM geo.weather_hour))
$$;

CREATE FUNCTION api.weather(p_council text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH d AS (
        SELECT lga_code, (starts_at AT TIME ZONE 'Australia/Melbourne')::date AS day, min(temperature_c) AS min_c, max(temperature_c) AS max_c,
               round(sum(rain_mm)::numeric,1) AS rain_mm, max(rain_chance) AS rain_chance, max(wind_kmh) AS wind_kmh, max(gust_kmh) AS gust_kmh
        FROM geo.weather_hour WHERE p_council IS NULL OR lga_code = p_council GROUP BY 1,2
    ), g AS (
        SELECT lga_code, day, jsonb_object_agg(technique, jsonb_build_object('good_hours',good_hours,'enough',good_hours >= hours_needed)) AS work
        FROM geo.good_hours() GROUP BY 1,2
    )
    SELECT jsonb_build_object(
        'credit',geo.weather_credit(),
        'limits_note','Example limits. A qualified person must set them.',
        'limits',(SELECT jsonb_agg(to_jsonb(r) ORDER BY technique) FROM geo.day_rule r),
        'days',coalesce((SELECT jsonb_agg(to_jsonb(d) || jsonb_build_object('lga_name',l.lga_name,'work',g.work) ORDER BY d.lga_code, d.day)
                         FROM d JOIN geo.lga l USING (lga_code) LEFT JOIN g USING (lga_code, day) WHERE d.day >= geo.today()),'[]'))
$$;

-- What is next at each site. An open order sets the date. Without one, the date is forecast from past visits.
CREATE FUNCTION api.next_work(p_council text DEFAULT NULL, p_site text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH known AS (
        SELECT coalesce(complete_until, (SELECT max(worked_on) FROM geo.work_log)) AS complete_until FROM geo.instance
    ), usual AS (
        SELECT greatest(coalesce((SELECT typical_error FROM geo.forecast_accuracy WHERE output = 'gap'),14),7)::integer AS days
    ), open_order AS (
        -- Work asked for and not finished. Orders more than 90 days past their date are old records, not next work.
        SELECT DISTINCT ON (site_id, coalesce(project_id,'')) site_id, coalesce(project_id,'') AS series, order_id, scheduled_on, due_on, requested_hours,
               status = 'in_progress' AS started, techniques
        FROM geo.work_order w
        WHERE status IN ('planned','in_progress') AND order_type <> 'capital_works'
          AND coalesce(due_on,scheduled_on) >= geo.today() - 90
          AND (status = 'in_progress' OR NOT EXISTS (SELECT FROM geo.work_log WHERE order_id = w.order_id))
        ORDER BY site_id, coalesce(project_id,''), scheduled_on, order_id
    ), item AS (
        SELECT coalesce(o.site_id,f.site_id) AS site_id, coalesce(o.series,f.series) AS series, o.order_id,
               CASE WHEN o.order_id IS NULL THEN 'forecast' ELSE 'order' END AS basis,
               coalesce(o.scheduled_on,f.next_on) AS next_on,
               CASE WHEN o.order_id IS NULL THEN f.next_on - usual.days ELSE o.scheduled_on END AS from_on,
               CASE WHEN o.order_id IS NULL THEN f.next_on + usual.days ELSE coalesce(o.due_on,o.scheduled_on + 28) END AS to_on,
               f.visits, f.last_on, f.hours, o.requested_hours, f.mix_l, coalesce(o.started,false) AS started,
               -- What the order asks for comes before what is usual. It has no chance, because it is not a forecast.
               coalesce((SELECT jsonb_agg(jsonb_build_object('code',species_code,'chance',NULL) ORDER BY species_code)
                         FROM geo.work_order_species k WHERE k.order_id = o.order_id), f.species, '[]') AS species,
               coalesce((SELECT jsonb_agg(jsonb_build_object('code',t,'chance',NULL) ORDER BY t) FROM unnest(o.techniques) t), f.techniques, '[]') AS techniques
        FROM geo.forecast f FULL JOIN open_order o ON o.site_id = f.site_id AND o.series = f.series CROSS JOIN usual
    ), placed AS (
        SELECT i.*, s.site_name, s.client_id, s.lga_code, l.lga_name, round(public.ST_X(s.geom)::numeric,5) AS longitude,
               round(public.ST_Y(s.geom)::numeric,5) AS latitude,
               CASE WHEN basis = 'forecast' AND next_on < geo.today() - greatest(180, 2 * (next_on - last_on)) THEN 'may_have_ended'
                    WHEN basis = 'forecast' AND to_on < geo.today() THEN 'check_records'
                    WHEN to_on < geo.today() THEN 'overdue'
                    WHEN from_on <= geo.today() THEN 'due_now' ELSE 'coming' END AS state
        FROM item i JOIN geo.site s USING (site_id) LEFT JOIN geo.lga l USING (lga_code)
        WHERE (p_council IS NULL OR s.lga_code = p_council) AND (p_site IS NULL OR s.site_id = p_site)
    ), good AS (
        SELECT * FROM geo.good_hours()
    ), rules AS (
        -- The rules that apply: one for each likely technique, or the general one.
        SELECT DISTINCT p.site_id, p.series, coalesce(r.technique,'any') AS technique
        FROM placed p LEFT JOIN LATERAL jsonb_array_elements(p.techniques) t ON true LEFT JOIN geo.day_rule r ON r.technique = t ->> 'code'
    ), day AS (
        SELECT p.site_id, p.series, g.day FROM placed p JOIN rules r USING (site_id, series) JOIN good g ON g.lga_code = p.lga_code AND g.technique = r.technique
        WHERE p.state IN ('overdue','due_now','coming','check_records') AND g.day >= greatest(p.from_on, geo.today())
        GROUP BY p.site_id, p.series, g.day HAVING bool_and(g.good_hours >= g.hours_needed)
    ), best AS (
        SELECT site_id, series, min(day) AS best_day FROM day GROUP BY 1,2
    ), horizon AS (
        SELECT lga_code, max(day) AS last_day FROM good GROUP BY 1
    )
    SELECT jsonb_build_object(
        'notice','Based on what was usually done here. Not a recommendation of the best treatment, and not application advice.',
        'records_complete_until',(SELECT complete_until FROM known),
        'made_at',(SELECT max(made_at) FROM geo.forecast),
        'weather',geo.weather_credit(),
        'limits_note','Example limits. A qualified person must set them.',
        'accuracy',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY array_position(ARRAY['gap','hours','mix','species','techniques'], output)) FROM geo.forecast_accuracy a),'[]'),
        'items',coalesce((
            SELECT jsonb_agg((to_jsonb(p) - '{species,started}'::text[]) || jsonb_build_object(
                'species',(SELECT coalesce(jsonb_agg(e || jsonb_build_object('name',common_name,'botanical_name',botanical_name) ORDER BY n),'[]')
                           FROM jsonb_array_elements(p.species) WITH ORDINALITY x(e,n) JOIN geo.species ON species_code = e ->> 'code'),
                'best_day',b.best_day,
                'day_reason',CASE
                    WHEN p.state = 'may_have_ended' THEN 'No visit for a long time. The work here may have ended.'
                    WHEN h.last_day IS NULL THEN 'No weather forecast for this site.'
                    WHEN b.best_day IS NOT NULL THEN 'First day with enough working hours inside the limits.'
                    WHEN p.from_on > h.last_day THEN 'Too far ahead for a weather forecast.'
                    ELSE 'No suitable day in the weather forecast.' END,
                'why',to_jsonb(array_remove(ARRAY[
                    CASE WHEN p.basis = 'order' THEN 'An order asks for this work' || CASE WHEN p.state = 'overdue' THEN ', and its date has passed. It may be done and not yet recorded' ELSE '' END
                         ELSE 'Forecast from ' || p.visits || CASE WHEN p.visits = 1 THEN ' past visit' ELSE ' past visits' END END,
                    CASE WHEN p.started THEN 'Work on it has started' END,
                    'Last logged visit ' || to_char(p.last_on,'FMDD Mon YYYY'),
                    CASE WHEN p.state = 'check_records' THEN 'The expected date has passed. Check if the work was done and not yet recorded' END,
                    CASE WHEN p.visits IS NULL THEN 'No past visits to learn from' WHEN p.visits < 3 THEN 'Few past visits, so treat it with care' END],NULL)))
                ORDER BY array_position(ARRAY['overdue','due_now','check_records','coming','may_have_ended'], p.state), p.next_on, p.site_id, p.series)
            FROM placed p LEFT JOIN best b USING (site_id, series) LEFT JOIN horizon h ON h.lga_code = p.lga_code),'[]'))
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA api, geo FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.weather(text), api.next_work(text,text) TO tengu_viewer, tengu_partner, tengu_company;
COMMIT;
NOTIFY pgrst, 'reload schema';
