#!/usr/bin/env bash
# Disposable, local-only issuer and database. No host ports or external delivery.
set -euo pipefail
cd "$(dirname "$0")"
lab="forena-dcr-$$"
pg_image=postgres:17.6-alpine
auth_image=supabase/gotrue@sha256:85c8323c05854ba911a8b2968c513e7e1b4cf7ebf75a30124ae923e7127cf01f
docker network create --internal "$lab" >/dev/null
cleanup() {
  docker rm -fv "$lab-auth" "$lab-db" >/dev/null 2>&1 || true
  docker network rm "$lab" >/dev/null
}
trap cleanup EXIT
docker run -d --name "$lab-db" --network "$lab" --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_PASSWORD=synthetic-only "$pg_image" >/dev/null
await_ready() {
  for _ in {1..40}; do
    if "$@" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  return 1
}
await_ready docker exec "$lab-db" pg_isready -h 127.0.0.1 -U postgres
docker exec -i "$lab-db" psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
create role supabase_auth_admin login createrole password 'synthetic-only';
create schema auth authorization supabase_auth_admin;
grant create on database postgres to supabase_auth_admin;
alter role supabase_auth_admin set search_path=auth;
SQL
docker run -d --name "$lab-auth" --network "$lab" \
  -e GOTRUE_DB_DRIVER=postgres -e "DATABASE_URL=postgres://supabase_auth_admin:synthetic-only@$lab-db/postgres" \
  -e GOTRUE_SITE_URL=http://localhost:3000 -e API_EXTERNAL_URL=http://127.0.0.1:9999 \
  -e GOTRUE_JWT_ISSUER=http://127.0.0.1:9999 -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 \
  -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_SECRET=synthetic-only-no-real-secret-0000000000000000000000 \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  -e GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH=/oauth/consent \
  -e GOTRUE_OAUTH_SERVER_ENABLED=true -e GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION=true "$auth_image" >/dev/null
await_ready docker exec "$lab-auth" wget -Y off -qO- http://127.0.0.1:9999/health
# Include the actual Next token policy. All configuration is local to this test client.
tar -C ../.. -cf - scripts/probes/next-dcr.mjs src/lib/mcp/oauth.ts |
  docker run --rm -i --network "container:$lab-auth" -w /tmp/probe \
    -e SITE_URL=http://localhost:3000 -e FORENA_MCP_OAUTH_ENABLED=true \
    -e FORENA_MCP_OAUTH_ISSUER_URL=http://127.0.0.1:9999 \
    -e FORENA_MCP_OAUTH_CLIENT_IDS=synthetic-preregistered \
    node:24-alpine sh -ec 'tar xf - && node scripts/probes/next-dcr.mjs'
