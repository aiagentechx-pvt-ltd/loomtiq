#!/bin/bash
# Fresh volumes only. Recreate with `docker compose down -v` if this role is missing.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE iam LOGIN PASSWORD 'iam';
CREATE DATABASE iam OWNER iam;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname iam <<'SQL'
CREATE SCHEMA iam AUTHORIZATION iam;
REVOKE ALL ON DATABASE iam FROM PUBLIC;
GRANT CONNECT, TEMP ON DATABASE iam TO iam;
SQL
