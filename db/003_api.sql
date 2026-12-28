BEGIN;

CREATE FUNCTION geo.filtered_orders(date,date,text,text) RETURNS SETOF geo.work_order
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT w.* FROM geo.work_order w JOIN geo.site s USING (site_id)
    WHERE ($1 IS NULL OR w.scheduled_on >= $1) AND ($2 IS NULL OR w.scheduled_on <= $2)
      AND ($4 IS NULL OR s.lga_code = $4)
      AND ($3 IS NULL OR EXISTS (
          SELECT FROM geo.work_order_species x WHERE x.order_id = w.order_id AND x.species_code = $3
      ))
$$;

CREATE FUNCTION geo.filtered_sightings(date,date,text,text) RETURNS SETOF geo.sighting
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT * FROM geo.sighting s
    WHERE ($1 IS NULL OR observed_on >= $1) AND ($2 IS NULL OR observed_on <= $2)
      AND ($3 IS NULL OR species_code = $3) AND ($4 IS NULL OR lga_code = $4)
$$;

CREATE FUNCTION geo.council_counts(date,date,text,text)
RETURNS TABLE (lga_code text, lga_name text, orders bigint, open_orders bigint,
               sites bigint, sightings bigint, gap numeric)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    WITH o AS (
        SELECT s.lga_code, count(*) AS orders,
               count(*) FILTER (WHERE w.status IN ('planned','in_progress')) AS open_orders,
               count(DISTINCT w.site_id) AS sites
        FROM geo.filtered_orders($1,$2,$3,NULL) w JOIN geo.site s USING (site_id)
        GROUP BY s.lga_code
    ), s AS (
        SELECT lga_code, count(*) AS sightings
        FROM geo.filtered_sightings($1,$2,$3,NULL) GROUP BY lga_code
    ), counts AS (
        SELECT l.lga_code, l.lga_name, coalesce(o.orders,0) AS orders,
               coalesce(o.open_orders,0) AS open_orders, coalesce(o.sites,0) AS sites,
               coalesce(s.sightings,0) AS sightings
        FROM geo.lga l LEFT JOIN o USING (lga_code) LEFT JOIN s USING (lga_code)
    ), shares AS (
        SELECT counts.*, round(100 * (
            sightings / nullif(sum(sightings) OVER (),0) - orders / nullif(sum(orders) OVER (),0)
        ), 1) AS gap
        FROM counts
    )
    SELECT * FROM shares
    WHERE ($4 IS NULL OR shares.lga_code = $4)
      AND ($3 IS NULL OR EXISTS (SELECT FROM geo.species WHERE species_code = $3))
$$;

CREATE FUNCTION geo.feature(geom public.geometry, properties jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','Feature','properties',properties,
                              'geometry',public.ST_AsGeoJSON(geom,5,0)::jsonb)
$$;

CREATE FUNCTION api.councils_geojson(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','FeatureCollection','features',coalesce(
        jsonb_agg(geo.feature(l.geom,to_jsonb(c)) ORDER BY c.lga_code),'[]'::jsonb))
    FROM geo.council_counts(p_from,p_to,p_species,p_council) c JOIN geo.lga l USING (lga_code)
$$;

CREATE FUNCTION api.sightings_geojson(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','FeatureCollection','features',coalesce(
        jsonb_agg(geo.feature(s.geom,(to_jsonb(s) - 'geom') ||
                  jsonb_build_object('common_name',sp.common_name,'lga_name',l.lga_name))
                  ORDER BY s.sighting_id),'[]'::jsonb))
    FROM geo.filtered_sightings(p_from,p_to,p_species,p_council) s
    JOIN geo.species sp USING (species_code) JOIN geo.lga l USING (lga_code)
$$;

CREATE FUNCTION api.work_orders_geojson(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','FeatureCollection','features',coalesce(
        jsonb_agg(geo.feature(s.geom,(to_jsonb(w) - 'site_id') || jsonb_build_object(
            'site_name',s.site_name,'asset_type',s.asset_type,'lga_code',s.lga_code,'lga_name',l.lga_name,
            'month',to_char(w.scheduled_on,'YYYY-MM'),'species',sp.names,'tasks',t.names
        )) ORDER BY w.order_id),'[]'::jsonb))
    FROM geo.filtered_orders(p_from,p_to,p_species,p_council) w
    JOIN geo.site s USING (site_id) JOIN geo.lga l USING (lga_code)
    CROSS JOIN LATERAL (
        SELECT string_agg(common_name, ', ' ORDER BY species_code) AS names
        FROM geo.work_order_species JOIN geo.species USING (species_code) WHERE order_id = w.order_id
    ) sp
    CROSS JOIN LATERAL (
        SELECT string_agg(task_type, ', ' ORDER BY task_no) AS names
        FROM geo.work_order_task WHERE order_id = w.order_id
    ) t
$$;

CREATE FUNCTION api.summary(
    p_from date DEFAULT NULL, p_to date DEFAULT NULL,
    p_species text DEFAULT NULL, p_council text DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH o AS (SELECT * FROM geo.filtered_orders(p_from,p_to,p_species,p_council)),
         s AS (SELECT * FROM geo.filtered_sightings(p_from,p_to,p_species,p_council)),
    months AS (
        SELECT to_char(scheduled_on,'YYYY-MM') AS month, count(*) AS orders, 0 AS sightings
        FROM o GROUP BY 1
        UNION ALL
        SELECT to_char(observed_on,'YYYY-MM'), 0, count(*) FROM s GROUP BY 1
    ), by_month AS (
        SELECT month, sum(orders) AS orders, sum(sightings) AS sightings FROM months GROUP BY month
    ), by_status AS (
        SELECT st.status, count(o.order_id) AS orders
        FROM (VALUES ('planned'),('in_progress'),('completed'),('cancelled')) st(status)
        LEFT JOIN o USING (status) GROUP BY st.status
    ), species_orders AS (
        SELECT species_code, count(*) AS orders FROM o JOIN geo.work_order_species USING (order_id)
        GROUP BY species_code
    ), species_sightings AS (
        SELECT species_code, count(*) AS sightings FROM s GROUP BY species_code
    ), by_species AS (
        SELECT species_code, common_name, botanical_name, coalesce(orders,0) AS orders,
               coalesce(sightings,0) AS sightings
        FROM geo.species JOIN (SELECT species_code FROM species_orders
                               UNION SELECT species_code FROM species_sightings) codes USING (species_code)
        LEFT JOIN species_orders USING (species_code) LEFT JOIN species_sightings USING (species_code)
        WHERE p_species IS NULL OR species_code = p_species
    )
    SELECT jsonb_build_object(
        'sample_data',true,
        'totals',(SELECT jsonb_build_object('orders',count(*),'open_orders',
            count(*) FILTER (WHERE status IN ('planned','in_progress')),
            'sites',count(DISTINCT site_id),'sightings',(SELECT count(*) FROM s)) FROM o),
        'by_month',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY month) FROM by_month m),'[]'),
        'by_status',(SELECT jsonb_agg(to_jsonb(st) ORDER BY status) FROM by_status st),
        'by_species',coalesce((SELECT jsonb_agg(to_jsonb(sp) ORDER BY species_code) FROM by_species sp),'[]'),
        'by_council',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY lga_code)
            FROM geo.council_counts(p_from,p_to,p_species,p_council) c),'[]')
    )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA api, geo FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA api TO tengu_viewer, tengu_partner;
COMMIT;
