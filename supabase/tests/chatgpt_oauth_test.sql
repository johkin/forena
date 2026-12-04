begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select ok(not has_schema_privilege('anon', 'mcp_private', 'USAGE'), 'anonymous has no access');
select ok(not has_schema_privilege('authenticated', 'mcp_private', 'USAGE'), 'web role has no access');
select ok(not has_table_privilege('service_role', 'mcp_private.records', 'SELECT'), 'service role has no table grant');
select ok(has_table_privilege('forena_mcp_oauth', 'mcp_private.records', 'INSERT'), 'issuer can persist protocol state');
select ok(not has_table_privilege('forena_mcp_oauth', 'public.people', 'SELECT'), 'issuer cannot read people directly');
select ok(not has_schema_privilege('forena_mcp_oauth', 'mcp_private', 'CREATE'), 'issuer cannot modify the schema');
select ok((select relrowsecurity from pg_class where oid = 'mcp_private.records'::regclass), 'RLS enabled');

select is((select count(*) from cron.job where jobname = 'forena-chatgpt-oauth-expiry' and active), 1::bigint, 'expired state cleanup scheduled');

select ok(mcp_private.admit('synthetic', 'registration'), 'first registration admitted');
update mcp_private.records set payload = '{"count":4}' where environment = 'synthetic' and model = 'Admission';
select ok(not mcp_private.admit('synthetic', 'registration'), 'registration quota enforced');
select ok(mcp_private.admit('another-synthetic-caller', 'registration'), 'independent caller can register');
update mcp_private.records set expires_at = now() where environment = 'synthetic' and model = 'Admission';
select ok(mcp_private.admit('synthetic', 'registration'), 'expired quota renews');

select * from finish();
rollback;
