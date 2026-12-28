BEGIN;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA geo;
CREATE SCHEMA auth;
CREATE SCHEMA api;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

CREATE TABLE geo.lga (
    lga_code text PRIMARY KEY,
    lga_name text NOT NULL,
    geom geometry(MultiPolygon,4326) NOT NULL
);
CREATE TABLE geo.species (
    species_code text PRIMARY KEY,
    common_name text NOT NULL,
    botanical_name text NOT NULL UNIQUE,
    weed_status text,
    source text NOT NULL
);
CREATE TABLE geo.sighting (
    sighting_id text PRIMARY KEY,
    species_code text NOT NULL REFERENCES geo.species,
    lga_code text NOT NULL REFERENCES geo.lga,
    observed_on date NOT NULL,
    provider text NOT NULL,
    licence text NOT NULL CHECK (licence IN ('CC-BY','CC0')),
    source_url text NOT NULL,
    geom geometry(Point,4326) NOT NULL
);
CREATE TABLE geo.site (
    site_id text PRIMARY KEY,
    site_name text NOT NULL,
    asset_type text NOT NULL CHECK (asset_type IN (
        'waterway','wetland','drain','retarding_basin','treatment_plant','pump_station'
    )),
    lga_code text NOT NULL REFERENCES geo.lga,
    geom geometry(Point,4326) NOT NULL
);
CREATE TABLE geo.work_order (
    order_id text PRIMARY KEY,
    site_id text NOT NULL REFERENCES geo.site,
    operator text NOT NULL CHECK (operator = 'Cristobal-Eco-Lab'),
    order_type text NOT NULL CHECK (order_type IN ('planned_maintenance','reactive')),
    scheduled_on date NOT NULL,
    status text NOT NULL CHECK (status IN ('planned','in_progress','completed','cancelled')),
    description text NOT NULL
);
CREATE TABLE geo.work_order_species (
    order_id text REFERENCES geo.work_order,
    species_code text REFERENCES geo.species,
    PRIMARY KEY (order_id,species_code)
);
CREATE TABLE geo.work_order_task (
    order_id text REFERENCES geo.work_order,
    task_no integer CHECK (task_no BETWEEN 1 AND 3),
    task_type text NOT NULL CHECK (task_type IN (
        'spray','cut_and_paint','hand_removal','slashing','planting','litter_removal'
    )),
    active_ingredient text CHECK (active_ingredient IS NULL OR task_type IN ('spray','cut_and_paint')),
    PRIMARY KEY (order_id,task_no)
);
CREATE TABLE auth.partner_token (
    jti uuid PRIMARY KEY,
    partner text NOT NULL,
    role text NOT NULL CHECK (role IN ('tengu_viewer','tengu_partner')),
    issued_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
    cancelled_at timestamptz
);
CREATE INDEX ON geo.lga USING gist (geom);
CREATE INDEX ON geo.sighting USING gist (geom);
CREATE INDEX ON geo.site USING gist (geom);
CREATE INDEX ON geo.sighting (species_code);
CREATE INDEX ON geo.sighting (lga_code);
CREATE INDEX ON geo.sighting (observed_on);
CREATE INDEX ON geo.site (lga_code);
CREATE INDEX ON geo.work_order (site_id);
CREATE INDEX ON geo.work_order (scheduled_on);
CREATE INDEX ON geo.work_order_species (species_code);
COMMIT;
