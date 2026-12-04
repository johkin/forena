-- Provision credentials separately. The runtime must never own this schema.
create role forena_mcp_oauth nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
create schema mcp_private;
revoke all on schema mcp_private from public, anon, authenticated, service_role;
grant usage on schema mcp_private to forena_mcp_oauth;
create table mcp_private.records (
  environment text not null,
  model text not null,
  id text not null,
  payload jsonb not null,
  expires_at timestamptz,
  primary key (environment, model, id)
);
create index on mcp_private.records (environment, (payload->>'grantId'));
create index on mcp_private.records (environment, model, (payload->>'uid'));
alter table mcp_private.records enable row level security;
revoke all on mcp_private.records from public, anon, authenticated, service_role;
grant select, insert, update, delete on mcp_private.records to forena_mcp_oauth;
create policy oauth_runtime on mcp_private.records to forena_mcp_oauth using (true) with check (true);
