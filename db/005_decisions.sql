-- Decisions: one environmental company sends its own sites, orders, logs and chemicals through the API.
-- Safe to run once on a database that has 004_work_logs.sql.
BEGIN;

-- One Tengu holds either the invented sample or one company's data, never both.
CREATE TABLE geo.instance (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    sample_data boolean NOT NULL,
    label text NOT NULL,
    complete_until date
);
INSERT INTO geo.instance (sample_data, label) SELECT true, 'Sample data' WHERE EXISTS (SELECT FROM geo.site);

-- Sites. The client is only an ID in the company's own system. A site may have no known location.
ALTER TABLE geo.site RENAME COLUMN client TO client_id;
ALTER TABLE geo.site ALTER COLUMN asset_type DROP NOT NULL,
    ALTER COLUMN lga_code DROP NOT NULL, ALTER COLUMN geom DROP NOT NULL;

-- Orders: what the client asked for, how often, and where.
ALTER TABLE geo.work_order DROP CONSTRAINT work_order_operator_check,
    DROP CONSTRAINT work_order_order_type_check,
    ADD CONSTRAINT work_order_order_type_check CHECK (order_type IN ('planned_maintenance','reactive','capital_works')),
    ALTER COLUMN description DROP NOT NULL,
    ADD COLUMN project_id text,
    ADD COLUMN due_on date,
    ADD COLUMN requested_hours numeric(8,2) CHECK (requested_hours >= 0),
    ADD COLUMN frequency_months numeric(5,2) CHECK (frequency_months > 0),
    ADD COLUMN techniques text[] NOT NULL DEFAULT '{}',
    ADD COLUMN geom geometry(Point,4326),
    ADD COLUMN location_source text CHECK (location_source IN ('work_order','project','site')),
    ADD CONSTRAINT work_order_location_check CHECK ((geom IS NULL) = (location_source IS NULL));
UPDATE geo.work_order w SET geom = s.geom, location_source = 'site' FROM geo.site s WHERE s.site_id = w.site_id AND s.geom IS NOT NULL;
CREATE INDEX ON geo.work_order (project_id);

ALTER TABLE geo.work_order_task DROP CONSTRAINT work_order_task_task_no_check,
    ADD CONSTRAINT work_order_task_task_no_check CHECK (task_no > 0),
    DROP CONSTRAINT work_order_task_task_type_check,
    ADD CONSTRAINT work_order_task_task_type_check CHECK (task_type IN (
        'spray','cut_and_paint','hand_removal','slashing','planting','litter_removal','watering',
        'brushcutting','spray_and_hand_weed','woody_weed_control','site_preparation','site_maintenance'
    ));

-- Logs. A log without its own point is shown at its order.
ALTER TABLE geo.work_log DROP CONSTRAINT work_log_activity_check,
    ADD CONSTRAINT work_log_activity_check CHECK (activity IN (
        'chemical_spray','brushcutting','hand_weeding','cut_and_paint','planting','litter_removal','watering',
        'slashing','spray_and_hand_weed','woody_weed_control','site_preparation','site_maintenance','support','other'
    )),
    ALTER COLUMN hours TYPE numeric(8,2),
    ALTER COLUMN note DROP NOT NULL, ALTER COLUMN geom DROP NOT NULL;
ALTER TABLE geo.work_order ADD CONSTRAINT work_order_techniques_check CHECK (techniques <@ ARRAY[
    'chemical_spray','brushcutting','hand_weeding','cut_and_paint','planting','litter_removal','watering',
    'slashing','spray_and_hand_weed','woody_weed_control','site_preparation','site_maintenance'
]);

CREATE TABLE geo.work_log_species (
    log_id text REFERENCES geo.work_log ON DELETE CASCADE,
    species_code text REFERENCES geo.species,
    cover_pct numeric(4,1) CHECK (cover_pct BETWEEN 0 AND 100),
    PRIMARY KEY (log_id,species_code)
);
CREATE INDEX ON geo.work_log_species (species_code);

-- Litres are litres of mix in the tank. Product is worked out from the mixing rate.
CREATE TABLE geo.chemical_use (
    use_id text PRIMARY KEY,
    order_id text NOT NULL REFERENCES geo.work_order,
    log_id text REFERENCES geo.work_log,
    used_on date NOT NULL,
    ingredient text NOT NULL CHECK (ingredient <> ''),
    mix_l numeric(10,3) NOT NULL CHECK (mix_l > 0),
    rate_per_l numeric(10,4) CHECK (rate_per_l > 0),
    rate_unit text CHECK (rate_unit IN ('ml','g')),
    product_amount numeric GENERATED ALWAYS AS (round(mix_l * rate_per_l, 3)) STORED,
    CONSTRAINT chemical_use_rate_check CHECK ((rate_per_l IS NULL) = (rate_unit IS NULL))
);
CREATE INDEX ON geo.chemical_use (order_id);
CREATE INDEX ON geo.chemical_use (log_id);
CREATE INDEX ON geo.chemical_use (used_on);

-- The company token: the only one that can send data, and only one at a time.
CREATE ROLE tengu_company NOLOGIN;
GRANT tengu_company TO authenticator;
GRANT USAGE ON SCHEMA api, auth TO tengu_company;
ALTER TABLE auth.partner_token DROP CONSTRAINT partner_token_role_check,
    ADD CONSTRAINT partner_token_role_check CHECK (role IN ('tengu_viewer','tengu_partner','tengu_company'));
CREATE UNIQUE INDEX one_company_token ON auth.partner_token (role) WHERE role = 'tengu_company' AND cancelled_at IS NULL;

CREATE OR REPLACE FUNCTION auth.check_token() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
    token_id uuid;
    token auth.partner_token%ROWTYPE;
BEGIN
    BEGIN
        token_id := (claims ->> 'jti')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        RAISE SQLSTATE 'PT403' USING MESSAGE = 'Invalid token identifier';
    END;
    SELECT * INTO token FROM auth.partner_token WHERE jti = token_id;
    IF NOT FOUND OR token.cancelled_at IS NOT NULL
        OR token.role IS DISTINCT FROM claims ->> 'role'
        OR token.partner IS DISTINCT FROM claims ->> 'sub'
        OR token.role IS DISTINCT FROM current_setting('role', true) THEN
        RAISE SQLSTATE 'PT403' USING MESSAGE = 'Token is not authorised';
    END IF;
    IF token.expires_at <= now()
       OR jsonb_typeof(claims -> 'exp') IS DISTINCT FROM 'number'
       OR (claims ->> 'exp')::numeric <= extract(epoch FROM now()) THEN
        RAISE SQLSTATE 'PT401' USING MESSAGE = 'Token expired or missing expiry';
    END IF;
    IF current_setting('request.method', true) IN ('GET','HEAD') THEN
        RETURN;
    END IF;
    IF token.role = 'tengu_company' AND current_setting('request.method', true) = 'POST'
       AND current_setting('request.path', true) = '/rpc/import_data' THEN
        RETURN;
    END IF;
    RAISE SQLSTATE 'PT405' USING MESSAGE = 'Only read requests are supported';
END;
$$;
GRANT EXECUTE ON FUNCTION auth.check_token() TO tengu_company;

-- ---------------------------------------------------------------- receiving data
CREATE FUNCTION geo.check_fields(item jsonb, allowed text[]) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
DECLARE unknown text;
BEGIN
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'must be an object';
    END IF;
    SELECT string_agg(k, ', ' ORDER BY k) INTO unknown FROM jsonb_object_keys(item) k WHERE k <> ALL (allowed);
    IF unknown IS NOT NULL THEN
        RAISE EXCEPTION 'unknown field: %', unknown;
    END IF;
END;
$$;

CREATE FUNCTION geo.read_point(item jsonb) RETURNS public.geometry
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
DECLARE
    lon float8 := (item ->> 'longitude')::float8;
    lat float8 := (item ->> 'latitude')::float8;
BEGIN
    IF lon IS NULL AND lat IS NULL THEN
        RETURN NULL;
    END IF;
    IF lon IS NULL OR lat IS NULL OR NOT (lon BETWEEN -180 AND 180 AND lat BETWEEN -90 AND 90) THEN
        RAISE EXCEPTION 'longitude and latitude must both be given, in degrees';
    END IF;
    RETURN public.ST_SetSRID(public.ST_MakePoint(lon, lat), 4326);
END;
$$;

-- Only YYYY-MM-DD. The database alone would also take "yesterday" and guess at 01/02/2026.
CREATE FUNCTION geo.read_date(item jsonb, field text) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
    IF item ->> field !~ '^\d{4}-\d{2}-\d{2}$' THEN
        RAISE EXCEPTION '% must be a date as YYYY-MM-DD', field;
    END IF;
    RETURN (item ->> field)::date;
END;
$$;

-- The code for a botanical name. A new name is added to the species list.
CREATE FUNCTION geo.species_for(name text) RETURNS text
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    clean text := trim(regexp_replace(name, '\s+', ' ', 'g'));
    code text;
BEGIN
    SELECT species_code INTO code FROM geo.species
    WHERE lower(botanical_name) IN (lower(clean), lower(clean) || ' agg.') ORDER BY botanical_name LIMIT 1;
    IF code IS NOT NULL THEN
        RETURN code;
    END IF;
    code := left(trim(BOTH '-' FROM regexp_replace(lower(clean), '[^a-z0-9]+', '-', 'g')), 60);
    IF coalesce(code, '') = '' THEN
        RAISE EXCEPTION 'species must be a botanical name';
    END IF;
    INSERT INTO geo.species (species_code, common_name, botanical_name, source) VALUES (code, clean, clean, 'company');
    RETURN code;
END;
$$;

-- Everything in one call. A record sent again replaces the earlier one. One error refuses the whole batch.
CREATE FUNCTION api.import_data(jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    company text := current_setting('request.jwt.claims', true)::jsonb ->> 'sub';
    part text;
    n bigint;
    item jsonb;
    entry jsonb;
    place public.geometry;
    source text;
    council text;
    added boolean;
    counts jsonb := '{}';
    n_added integer;
    n_replaced integer;
    problem text;
    more text;
BEGIN
    IF (SELECT sample_data FROM geo.instance) IS DISTINCT FROM false THEN
        RAISE SQLSTATE 'PT409' USING MESSAGE = 'This Tengu holds sample data and cannot take company data';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('tengu import'));
    BEGIN
        PERFORM geo.check_fields($1, ARRAY['sites','orders','logs','chemicals','complete_until']);
        FOREACH part IN ARRAY ARRAY['sites','orders','logs','chemicals'] LOOP
            n := NULL; n_added := 0; n_replaced := 0;
            IF jsonb_typeof(coalesce($1 -> part, '[]')) <> 'array' THEN
                RAISE EXCEPTION 'must be a list';
            END IF;
            FOR item, n IN SELECT * FROM jsonb_array_elements(coalesce($1 -> part, '[]')) WITH ORDINALITY LOOP
                IF part = 'sites' THEN
                    PERFORM geo.check_fields(item, ARRAY['site_id','site_name','client_id','asset_type','council','longitude','latitude']);
                    place := geo.read_point(item);
                    SELECT lga_code INTO council FROM geo.lga WHERE public.ST_Intersects(geom, place) ORDER BY lga_code LIMIT 1;
                    IF council IS NULL AND item ->> 'council' IS NOT NULL THEN
                        SELECT lga_code INTO council FROM geo.lga WHERE lower(lga_name) = lower(item ->> 'council');
                        IF NOT FOUND THEN
                            RAISE EXCEPTION 'council is not in the council list: %', item ->> 'council';
                        END IF;
                    END IF;
                    INSERT INTO geo.site AS t (site_id, site_name, client_id, asset_type, lga_code, geom)
                    VALUES (item ->> 'site_id', item ->> 'site_name', item ->> 'client_id', item ->> 'asset_type', council, place)
                    ON CONFLICT (site_id) DO UPDATE SET site_name = excluded.site_name, client_id = excluded.client_id,
                        asset_type = excluded.asset_type, lga_code = excluded.lga_code, geom = excluded.geom
                    RETURNING t.xmax = 0 INTO added;

                ELSIF part = 'orders' THEN
                    PERFORM geo.check_fields(item, ARRAY['order_id','site_id','project_id','order_type','status','scheduled_on','due_on',
                        'requested_hours','frequency_months','description','requested','techniques','species',
                        'longitude','latitude','location_source']);
                    place := geo.read_point(item);
                    source := item ->> 'location_source';
                    IF place IS NOT NULL THEN
                        source := coalesce(source, 'work_order');
                    ELSIF source = 'site' THEN
                        SELECT geom INTO place FROM geo.site WHERE site_id = item ->> 'site_id';
                        IF place IS NULL THEN source := NULL; END IF;
                    ELSIF source IS NOT NULL THEN
                        RAISE EXCEPTION 'location_source needs longitude and latitude';
                    END IF;
                    INSERT INTO geo.work_order AS t (order_id, site_id, operator, order_type, scheduled_on, status, description, project_id,
                        due_on, requested_hours, frequency_months, techniques, geom, location_source)
                    VALUES (item ->> 'order_id', item ->> 'site_id', company, item ->> 'order_type', geo.read_date(item, 'scheduled_on'),
                        item ->> 'status', item ->> 'description', item ->> 'project_id', geo.read_date(item, 'due_on'),
                        (item ->> 'requested_hours')::numeric, (item ->> 'frequency_months')::numeric,
                        ARRAY(SELECT jsonb_array_elements_text(coalesce(item -> 'techniques', '[]'))), place, source)
                    ON CONFLICT (order_id) DO UPDATE SET site_id = excluded.site_id, operator = excluded.operator,
                        order_type = excluded.order_type, scheduled_on = excluded.scheduled_on, status = excluded.status,
                        description = excluded.description, project_id = excluded.project_id, due_on = excluded.due_on,
                        requested_hours = excluded.requested_hours, frequency_months = excluded.frequency_months,
                        techniques = excluded.techniques, geom = excluded.geom, location_source = excluded.location_source
                    RETURNING t.xmax = 0 INTO added;
                    DELETE FROM geo.work_order_species WHERE order_id = item ->> 'order_id';
                    INSERT INTO geo.work_order_species
                    SELECT DISTINCT item ->> 'order_id', geo.species_for(s) FROM jsonb_array_elements_text(coalesce(item -> 'species', '[]')) s;
                    DELETE FROM geo.work_order_task WHERE order_id = item ->> 'order_id';
                    INSERT INTO geo.work_order_task (order_id, task_no, task_type)
                    SELECT item ->> 'order_id', i, s FROM jsonb_array_elements_text(coalesce(item -> 'requested', '[]')) WITH ORDINALITY r(s, i);

                ELSIF part = 'logs' THEN
                    PERFORM geo.check_fields(item, ARRAY['log_id','order_id','worked_on','activity','people','hours','note','species','longitude','latitude']);
                    INSERT INTO geo.work_log AS t (log_id, order_id, worked_on, activity, people, hours, note, geom)
                    VALUES (item ->> 'log_id', item ->> 'order_id', geo.read_date(item, 'worked_on'), item ->> 'activity',
                        (item ->> 'people')::integer, (item ->> 'hours')::numeric, item ->> 'note', geo.read_point(item))
                    ON CONFLICT (log_id) DO UPDATE SET order_id = excluded.order_id, worked_on = excluded.worked_on,
                        activity = excluded.activity, people = excluded.people, hours = excluded.hours,
                        note = excluded.note, geom = excluded.geom
                    RETURNING t.xmax = 0 INTO added;
                    DELETE FROM geo.work_log_species WHERE log_id = item ->> 'log_id';
                    FOR entry IN SELECT * FROM jsonb_array_elements(coalesce(item -> 'species', '[]')) LOOP
                        PERFORM geo.check_fields(entry, ARRAY['name','cover_pct']);
                        INSERT INTO geo.work_log_species
                        VALUES (item ->> 'log_id', geo.species_for(entry ->> 'name'), (entry ->> 'cover_pct')::numeric);
                    END LOOP;

                ELSE
                    PERFORM geo.check_fields(item, ARRAY['use_id','order_id','log_id','used_on','ingredient','mix_l','rate_per_l','rate_unit']);
                    INSERT INTO geo.chemical_use AS t (use_id, order_id, log_id, used_on, ingredient, mix_l, rate_per_l, rate_unit)
                    VALUES (item ->> 'use_id', item ->> 'order_id', item ->> 'log_id', geo.read_date(item, 'used_on'), item ->> 'ingredient',
                        (item ->> 'mix_l')::numeric, (item ->> 'rate_per_l')::numeric, item ->> 'rate_unit')
                    ON CONFLICT (use_id) DO UPDATE SET order_id = excluded.order_id, log_id = excluded.log_id,
                        used_on = excluded.used_on, ingredient = excluded.ingredient, mix_l = excluded.mix_l,
                        rate_per_l = excluded.rate_per_l, rate_unit = excluded.rate_unit
                    RETURNING t.xmax = 0 INTO added;
                END IF;
                IF added THEN n_added := n_added + 1; ELSE n_replaced := n_replaced + 1; END IF;
            END LOOP;
            counts := counts || jsonb_build_object(part, jsonb_build_object('added', n_added, 'replaced', n_replaced));
        END LOOP;
        part := NULL; n := NULL;
        IF $1 ? 'complete_until' THEN
            UPDATE geo.instance SET complete_until = geo.read_date($1, 'complete_until');
        END IF;
    EXCEPTION WHEN data_exception OR integrity_constraint_violation OR raise_exception THEN
        GET STACKED DIAGNOSTICS problem = MESSAGE_TEXT, more = PG_EXCEPTION_DETAIL;
        -- The detail of a broken link names the missing ID. Other details repeat the whole record.
        IF more LIKE 'Key %' THEN problem := problem || '. ' || more; END IF;
        RAISE SQLSTATE 'PT400' USING
            MESSAGE = concat_ws(' ', coalesce(part, 'body'), 'row ' || n) || ': ' || problem,
            DETAIL = 'Nothing was saved';
    END;
    RETURN counts;
END;
$$;

-- ---------------------------------------------------------------- reading data
CREATE OR REPLACE FUNCTION api.work_orders_geojson(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','FeatureCollection','features',coalesce(
        jsonb_agg(geo.feature(w.geom,(to_jsonb(w) - 'geom' - 'techniques') || jsonb_build_object(
            'client_id',s.client_id,'site_name',s.site_name,'asset_type',s.asset_type,'lga_code',s.lga_code,'lga_name',l.lga_name,
            'month',to_char(w.scheduled_on,'YYYY-MM'),'species',sp.names,'tasks',t.names,
            'techniques',array_to_string(w.techniques,', '),'hours',g.hours
        )) ORDER BY w.order_id),'[]'::jsonb))
    FROM geo.filtered_orders(p_from,p_to,p_species,p_council) w
    JOIN geo.site s USING (site_id) LEFT JOIN geo.lga l USING (lga_code)
    CROSS JOIN LATERAL (
        SELECT string_agg(common_name, ', ' ORDER BY species_code) AS names
        FROM geo.work_order_species JOIN geo.species USING (species_code) WHERE order_id = w.order_id
    ) sp
    CROSS JOIN LATERAL (
        SELECT string_agg(task_type, ', ' ORDER BY task_no) AS names
        FROM geo.work_order_task WHERE order_id = w.order_id
    ) t
    CROSS JOIN LATERAL (SELECT coalesce(sum(hours),0) AS hours FROM geo.work_log WHERE order_id = w.order_id) g
    WHERE w.geom IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION api.work_logs_geojson(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','FeatureCollection','features',coalesce(
        jsonb_agg(geo.feature(coalesce(g.geom,w.geom),(to_jsonb(g) - 'geom') || jsonb_build_object(
            'activity_name',upper(left(g.activity,1)) || replace(substr(g.activity,2),'_',' '),
            'site_id',s.site_id,'client_id',s.client_id,'site_name',s.site_name,'asset_type',s.asset_type,'lga_code',s.lga_code,'lga_name',l.lga_name,
            'month',to_char(g.worked_on,'YYYY-MM'),'species',sp.names,'operator',w.operator
        )) ORDER BY g.log_id),'[]'::jsonb))
    FROM geo.filtered_logs(p_from,p_to,p_species,p_council) g
    JOIN geo.work_order w USING (order_id) JOIN geo.site s USING (site_id) LEFT JOIN geo.lga l USING (lga_code)
    CROSS JOIN LATERAL (
        SELECT string_agg(common_name, ', ' ORDER BY species_code) AS names
        FROM geo.work_order_species JOIN geo.species USING (species_code) WHERE order_id = g.order_id
    ) sp
    WHERE coalesce(g.geom,w.geom) IS NOT NULL
$$;

-- The summary keeps everything it had. It gains the label and the count of orders that no map can show.
CREATE OR REPLACE FUNCTION api.summary(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH g AS (SELECT * FROM geo.filtered_logs(p_from,p_to,p_species,p_council)),
    by_activity AS (
        SELECT activity, count(*) AS logs, sum(hours) AS hours FROM g GROUP BY activity
    )
    SELECT geo.summary_orders(p_from,p_to,p_species,p_council) || jsonb_build_object(
        'sample_data',(SELECT sample_data FROM geo.instance),
        'data_label',(SELECT label FROM geo.instance),
        'orders_without_location',(SELECT count(*) FROM geo.filtered_orders(p_from,p_to,p_species,p_council) WHERE geom IS NULL),
        'work_logs',jsonb_build_object(
            'logs',(SELECT count(*) FROM g),
            'hours',(SELECT coalesce(sum(hours),0) FROM g),
            'by_activity',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY hours DESC, activity) FROM by_activity a),'[]')
        ))
$$;

CREATE FUNCTION geo.chemical_notice() RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT CASE WHEN sample_data THEN 'Example only, not application advice' ELSE 'Not application advice' END FROM geo.instance
$$;

-- Which chemicals, and how much. Mix litres are not added across ingredients, because one tank holds several.
CREATE FUNCTION api.chemicals(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL, p_site text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH u AS (
        SELECT c.*, w.site_id, to_char(c.used_on,'YYYY-MM') AS month
        FROM geo.chemical_use c JOIN geo.filtered_orders(NULL,NULL,p_species,p_council) w USING (order_id)
        WHERE (p_from IS NULL OR c.used_on >= p_from) AND (p_to IS NULL OR c.used_on <= p_to)
          AND (p_site IS NULL OR w.site_id = p_site)
    ), grouped AS (
        SELECT ingredient, month, site_id, grouping(month, site_id) AS level, count(*) AS uses, count(DISTINCT order_id) AS orders,
               sum(mix_l) AS mix_l, coalesce(sum(product_amount) FILTER (WHERE rate_unit = 'ml'),0) AS product_ml,
               coalesce(sum(product_amount) FILTER (WHERE rate_unit = 'g'),0) AS product_g,
               count(*) FILTER (WHERE rate_per_l IS NULL) AS uses_without_rate
        FROM u GROUP BY GROUPING SETS ((ingredient), (ingredient, month), (ingredient, site_id))
    )
    SELECT jsonb_build_object(
        'notice',geo.chemical_notice(),
        'by_ingredient',coalesce(jsonb_agg(to_jsonb(g) - '{month,site_id,level}'::text[] ORDER BY uses DESC, ingredient) FILTER (WHERE level = 3),'[]'),
        'by_month',coalesce(jsonb_agg(to_jsonb(g) - '{site_id,level}'::text[] ORDER BY month, ingredient) FILTER (WHERE level = 1),'[]'),
        'by_site',coalesce(jsonb_agg((to_jsonb(g) - '{month,level}'::text[]) || jsonb_build_object('site_name',s.site_name)
                                     ORDER BY site_id, ingredient) FILTER (WHERE level = 2),'[]')
    ) FROM grouped g LEFT JOIN geo.site s USING (site_id)
$$;

-- One site: what was asked for, what was done at each visit, with what, and which species were there.
CREATE FUNCTION api.site_detail(p_site text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object(
        'notice',geo.chemical_notice(),
        'site',(SELECT jsonb_build_object('site_id',site_id,'site_name',site_name,'client_id',client_id,'asset_type',asset_type,
                    'lga_code',lga_code,'lga_name',lga_name,
                    'longitude',round(public.ST_X(s.geom)::numeric,5),'latitude',round(public.ST_Y(s.geom)::numeric,5))
                FROM geo.site s LEFT JOIN geo.lga l USING (lga_code) WHERE site_id = p_site),
        'visits',coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'order_id',w.order_id,'project_id',w.project_id,'order_type',w.order_type,'status',w.status,
                'scheduled_on',w.scheduled_on,'due_on',w.due_on,'frequency_months',w.frequency_months,
                'requested_hours',w.requested_hours,
                'requested',(SELECT coalesce(jsonb_agg(task_type ORDER BY task_no),'[]') FROM geo.work_order_task WHERE order_id = w.order_id),
                'techniques',w.techniques,'location_source',w.location_source,
                'first_worked_on',g.first_on,'last_worked_on',g.last_on,'hours',g.hours,'activities',g.activities,
                'species',(SELECT coalesce(jsonb_agg(botanical_name ORDER BY botanical_name),'[]')
                           FROM geo.work_order_species JOIN geo.species USING (species_code) WHERE order_id = w.order_id),
                'chemicals',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY ingredient, rate_unit),'[]') FROM (
                    SELECT ingredient, sum(mix_l) AS mix_l, sum(product_amount) AS product_amount, rate_unit
                    FROM geo.chemical_use WHERE order_id = w.order_id GROUP BY ingredient, rate_unit) c)
            ) ORDER BY coalesce(g.first_on,w.scheduled_on), w.order_id)
            FROM geo.work_order w CROSS JOIN LATERAL (
                SELECT min(worked_on) AS first_on, max(worked_on) AS last_on, coalesce(sum(hours),0) AS hours,
                       coalesce(jsonb_agg(DISTINCT activity) FILTER (WHERE activity IS NOT NULL),'[]') AS activities
                FROM geo.work_log WHERE order_id = w.order_id
            ) g WHERE w.site_id = p_site),'[]'),
        'species',coalesce((
            SELECT jsonb_agg(to_jsonb(x) ORDER BY orders DESC, botanical_name) FROM (
                SELECT species_code, common_name, botanical_name, count(*) AS orders, max(scheduled_on) AS last_order_on
                FROM geo.work_order JOIN geo.work_order_species USING (order_id) JOIN geo.species USING (species_code)
                WHERE site_id = p_site GROUP BY species_code, common_name, botanical_name) x),'[]'),
        'cover',coalesce((
            SELECT jsonb_agg(jsonb_build_object('worked_on',worked_on,'species_code',species_code,'cover_pct',cover_pct)
                             ORDER BY worked_on, species_code, log_id)
            FROM geo.work_log_species JOIN geo.work_log USING (log_id) JOIN geo.work_order USING (order_id)
            WHERE site_id = p_site AND cover_pct IS NOT NULL),'[]')
    )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA api, geo FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.chemicals(date,date,text,text,text), api.site_detail(text) TO tengu_viewer, tengu_partner;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA api TO tengu_company;
COMMIT;
NOTIFY pgrst, 'reload schema';
