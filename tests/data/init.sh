#!/bin/sh
set -eu
for file in /docker-entrypoint-initdb.d/tengu/*.sql; do
    psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$file"
done
