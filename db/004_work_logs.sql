-- Work logs: what was done on the ground, day by day. Safe to run once on a database made by version 0.1.0.
BEGIN;

ALTER TABLE geo.work_order_task DROP CONSTRAINT work_order_task_task_type_check;
ALTER TABLE geo.work_order_task ADD CONSTRAINT work_order_task_task_type_check CHECK (task_type IN (
    'spray','cut_and_paint','hand_removal','slashing','planting','litter_removal','watering'
));

-- Who the site belongs to. Filled when the sample is loaded.
ALTER TABLE geo.site ADD COLUMN client text NOT NULL DEFAULT 'Not recorded';

CREATE TABLE geo.work_log (
    log_id text PRIMARY KEY,
    order_id text NOT NULL REFERENCES geo.work_order,
    worked_on date NOT NULL,
    activity text NOT NULL CHECK (activity IN (
        'chemical_spray','brushcutting','hand_weeding','cut_and_paint','planting','litter_removal','watering'
    )),
    people integer NOT NULL CHECK (people > 0),
    hours numeric(6,1) NOT NULL CHECK (hours > 0),
    note text NOT NULL,
    geom geometry(Point,4326) NOT NULL
);
CREATE INDEX ON geo.work_log USING gist (geom);
CREATE INDEX ON geo.work_log (order_id);
CREATE INDEX ON geo.work_log (worked_on);

CREATE FUNCTION geo.filtered_logs(date,date,text,text) RETURNS SETOF geo.work_log
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT g.* FROM geo.work_log g JOIN geo.work_order w USING (order_id) JOIN geo.site s USING (site_id)
    WHERE ($1 IS NULL OR g.worked_on >= $1) AND ($2 IS NULL OR g.worked_on <= $2)
      AND ($4 IS NULL OR s.lga_code = $4)
      AND ($3 IS NULL OR EXISTS (
          SELECT FROM geo.work_order_species x WHERE x.order_id = g.order_id AND x.species_code = $3
      ))
$$;

CREATE FUNCTION api.work_logs_geojson(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','FeatureCollection','features',coalesce(
        jsonb_agg(geo.feature(g.geom,(to_jsonb(g) - 'geom') || jsonb_build_object(
            'activity_name',upper(left(g.activity,1)) || replace(substr(g.activity,2),'_',' '),
            'site_id',s.site_id,'client',s.client,'site_name',s.site_name,'asset_type',s.asset_type,'lga_code',s.lga_code,'lga_name',l.lga_name,
            'month',to_char(g.worked_on,'YYYY-MM'),'species',sp.names,'operator',w.operator
        )) ORDER BY g.log_id),'[]'::jsonb))
    FROM geo.filtered_logs(p_from,p_to,p_species,p_council) g
    JOIN geo.work_order w USING (order_id) JOIN geo.site s USING (site_id) JOIN geo.lga l USING (lga_code)
    CROSS JOIN LATERAL (
        SELECT string_agg(common_name, ', ' ORDER BY species_code) AS names
        FROM geo.work_order_species JOIN geo.species USING (species_code) WHERE order_id = g.order_id
    ) sp
$$;

-- The summary keeps everything it had and gains "work_logs".
ALTER FUNCTION api.summary(date,date,text,text) SET SCHEMA geo;
ALTER FUNCTION geo.summary(date,date,text,text) RENAME TO summary_orders;
REVOKE ALL ON FUNCTION geo.summary_orders(date,date,text,text) FROM tengu_viewer, tengu_partner;

CREATE FUNCTION api.summary(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH g AS (SELECT * FROM geo.filtered_logs(p_from,p_to,p_species,p_council)),
    by_activity AS (
        SELECT activity, count(*) AS logs, sum(hours) AS hours FROM g GROUP BY activity
    )
    SELECT geo.summary_orders(p_from,p_to,p_species,p_council) || jsonb_build_object('work_logs',jsonb_build_object(
        'logs',(SELECT count(*) FROM g),
        'hours',(SELECT coalesce(sum(hours),0) FROM g),
        'by_activity',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY hours DESC, activity) FROM by_activity a),'[]')
    ))
$$;

REVOKE ALL ON FUNCTION geo.filtered_logs(date,date,text,text), api.work_logs_geojson(date,date,text,text),
    api.summary(date,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.work_logs_geojson(date,date,text,text), api.summary(date,date,text,text)
    TO tengu_viewer, tengu_partner;
COMMIT;
NOTIFY pgrst, 'reload schema';
