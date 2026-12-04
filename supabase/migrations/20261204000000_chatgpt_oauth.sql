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

-- One counter per origin, pseudonymous caller network and endpoint, shared by all function instances.
create function mcp_private.admit(target_environment text, bucket text)
returns boolean language sql volatile security invoker set search_path = '' as $$
  with permitted as (
    insert into mcp_private.records as counter (environment, model, id, payload, expires_at)
    select target_environment, 'Admission', bucket, '{"count":1}'::jsonb,
      now() + case bucket when 'registration' then interval '1 hour' else interval '1 minute' end
    where bucket in ('registration', 'authorization')
    on conflict (environment, model, id) do update set
      payload = case when counter.expires_at <= now() then excluded.payload
        else jsonb_build_object('count', (counter.payload->>'count')::int + 1) end,
      expires_at = case when counter.expires_at <= now() then excluded.expires_at else counter.expires_at end
    where counter.expires_at <= now() or (counter.payload->>'count')::int <
      case bucket when 'registration' then 4 else 60 end
    returning id
  )
  select exists (select from permitted)
$$;
revoke all on function mcp_private.admit(text, text) from public, anon, authenticated, service_role;
grant execute on function mcp_private.admit(text, text) to forena_mcp_oauth;

create index on mcp_private.records (expires_at) where expires_at is not null;
select cron.schedule('forena-chatgpt-oauth-expiry', '*/10 * * * *',
  $cron$delete from mcp_private.records where expires_at <= now()$cron$);
