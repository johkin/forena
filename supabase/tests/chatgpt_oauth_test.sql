begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select ok(not has_schema_privilege('anon', 'mcp_private', 'USAGE'), 'anonymous has no access');
select ok(not has_schema_privilege('authenticated', 'mcp_private', 'USAGE'), 'web role has no access');
select ok(not has_table_privilege('service_role', 'mcp_private.records', 'SELECT'), 'service role has no table grant');
select ok(has_table_privilege('forena_mcp_oauth', 'mcp_private.records', 'INSERT'), 'issuer can persist protocol state');
select ok(not has_table_privilege('forena_mcp_oauth', 'public.people', 'SELECT'), 'issuer cannot read people directly');
select ok(not has_schema_privilege('forena_mcp_oauth', 'mcp_private', 'CREATE'), 'issuer cannot modify the schema');
select ok((select relrowsecurity from pg_class where oid = 'mcp_private.records'::regclass), 'RLS enabled');

select * from finish();
rollback;
