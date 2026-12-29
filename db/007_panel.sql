-- What the Tengu panel reads: every record once, small enough for the page to filter by itself, and next work as a map layer.
BEGIN;

-- Orders and logs without a location are included, so the panel's totals are complete.
CREATE FUNCTION api.records() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    WITH work AS (
        SELECT order_id, sum(hours) AS hours, min(worked_on) AS first_on FROM geo.work_log GROUP BY order_id
    ), tank AS (
        -- One tank holds several ingredients, so a day's litres are those of its largest ingredient.
        -- The records do not number the tanks, so a day with different tanks is counted low.
        SELECT order_id, sum(mix_l) AS mix_l FROM (
            SELECT order_id, used_on, max(mix_l) AS mix_l FROM (
                SELECT order_id, used_on, ingredient, sum(mix_l) AS mix_l FROM geo.chemical_use GROUP BY 1,2,3) i
            GROUP BY 1,2) d GROUP BY 1
    ), weeds AS (
        SELECT order_id, jsonb_agg(species_code ORDER BY species_code) AS codes FROM geo.work_order_species GROUP BY order_id
    )
    SELECT jsonb_build_object(
        'label',(SELECT label FROM geo.instance),
        'complete_until',(SELECT coalesce(complete_until,(SELECT max(worked_on) FROM geo.work_log)) FROM geo.instance),
        'chemical_notice',geo.chemical_notice(),
        'sites',coalesce((
            SELECT jsonb_agg(jsonb_build_object('site_id',s.site_id,'site_name',s.site_name,'client_id',s.client_id,'lga_code',s.lga_code,
                'lga_name',l.lga_name,'longitude',round(public.ST_X(s.geom)::numeric,5),'latitude',round(public.ST_Y(s.geom)::numeric,5))
                ORDER BY s.site_name, s.site_id)
            FROM geo.site s LEFT JOIN geo.lga l USING (lga_code)),'[]'),
        'species',coalesce((
            SELECT jsonb_object_agg(species_code, jsonb_build_object('name',common_name,'botanical_name',botanical_name))
            FROM geo.species),'{}'),
        'orders',coalesce((
            SELECT jsonb_agg(jsonb_build_object('order_id',w.order_id,'site_id',w.site_id,'scheduled_on',w.scheduled_on,'due_on',w.due_on,
                'status',w.status,'requested_hours',w.requested_hours,'worked_on',g.first_on,'hours',coalesce(g.hours,0),
                'mix_l',coalesce(t.mix_l,0),'species',coalesce(k.codes,'[]')) ORDER BY w.order_id)
            FROM geo.work_order w LEFT JOIN work g USING (order_id) LEFT JOIN tank t USING (order_id) LEFT JOIN weeds k USING (order_id)),'[]'),
        'logs',coalesce((
            SELECT jsonb_agg(jsonb_build_object('order_id',order_id,'worked_on',worked_on,'activity',activity,'hours',hours) ORDER BY log_id)
            FROM geo.work_log),'[]'),
        'chemicals',coalesce((
            SELECT jsonb_agg(to_jsonb(c) ORDER BY order_id, month, ingredient) FROM (
                SELECT order_id, to_char(used_on,'YYYY-MM') AS month, ingredient, sum(mix_l) AS mix_l,
                       coalesce(sum(product_amount) FILTER (WHERE rate_unit = 'ml'),0) AS product_ml,
                       coalesce(sum(product_amount) FILTER (WHERE rate_unit = 'g'),0) AS product_g
                FROM geo.chemical_use GROUP BY 1,2,3) c),'[]'))
$$;

-- Next work with a location, without the sites where the work may have ended.
CREATE FUNCTION api.next_work_geojson() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT jsonb_build_object('type','FeatureCollection','features',coalesce(jsonb_agg(jsonb_build_object(
        'type','Feature',
        'geometry',jsonb_build_object('type','Point','coordinates',jsonb_build_array(i -> 'longitude', i -> 'latitude')),
        'properties',jsonb_build_object(
            'site_id',i -> 'site_id','site_name',i -> 'site_name','client_id',i -> 'client_id','lga_name',i -> 'lga_name','state',i -> 'state',
            'group',CASE i ->> 'state' WHEN 'overdue' THEN 'Due or overdue' WHEN 'due_now' THEN 'Due or overdue'
                    WHEN 'check_records' THEN 'Check the records' ELSE 'Coming' END,
            'date_from',CASE i ->> 'basis' WHEN 'order' THEN 'Order' ELSE 'Forecast' END,
            'from_on',i -> 'from_on','to_on',i -> 'to_on','best_day',i -> 'best_day','order_id',i -> 'order_id',
            'species',(SELECT string_agg(x ->> 'name', ', ' ORDER BY n) FROM jsonb_array_elements(i -> 'species') WITH ORDINALITY s(x,n)),
            'techniques',(SELECT string_agg(x ->> 'code', ', ' ORDER BY n) FROM jsonb_array_elements(i -> 'techniques') WITH ORDINALITY t(x,n)))
        ) ORDER BY array_position(ARRAY['check_records','coming','due_now','overdue'], i ->> 'state'), n DESC),'[]'))  -- the most urgent is drawn last, on top
    FROM jsonb_array_elements(api.next_work() -> 'items') WITH ORDINALITY e(i,n)
    WHERE jsonb_typeof(i -> 'longitude') = 'number' AND i ->> 'state' <> 'may_have_ended'
$$;

REVOKE ALL ON FUNCTION api.records(), api.next_work_geojson() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.records(), api.next_work_geojson() TO tengu_viewer, tengu_partner, tengu_company;
COMMIT;
NOTIFY pgrst, 'reload schema';
