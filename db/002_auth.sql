\getenv authenticator_password AUTHENTICATOR_PASSWORD
BEGIN;
CREATE ROLE tengu_viewer NOLOGIN;
CREATE ROLE tengu_partner NOLOGIN;
CREATE ROLE authenticator LOGIN NOINHERIT PASSWORD :'authenticator_password';
GRANT tengu_viewer, tengu_partner TO authenticator;
GRANT USAGE ON SCHEMA api, auth TO tengu_viewer, tengu_partner;

CREATE FUNCTION auth.check_token() RETURNS void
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
    IF current_setting('request.method', true) NOT IN ('GET','HEAD') THEN
        RAISE SQLSTATE 'PT405' USING MESSAGE = 'Only read requests are supported';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION auth.check_token() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.check_token() TO tengu_viewer, tengu_partner;
COMMIT;
\unset authenticator_password
