#!/bin/sh
# Runs once, when the PostgreSQL data volume is first initialised.
# POSTGRES_DB (the content database) is created by the image itself;
# this adds the admin database, owned by the same user.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
CREATE DATABASE "${ADMIN_DB_NAME:-loomwork_admin}" OWNER "$POSTGRES_USER";
SQL
