begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select is((select rolcanlogin from pg_roles where rolname = 'forena_mcp_oauth'),false,'definer cannot log in');
select is((select proowner::regrole::text from pg_proc where oid =
  'public.mcp_oauth_store(text,text,text,text,jsonb,integer)'::regprocedure),'forena_mcp_oauth','definer owns RPC');
select ok(not has_schema_privilege('forena_mcp_oauth','public','CREATE'),'definer cannot create public objects');
select ok(not has_table_privilege('forena_mcp_oauth','public.people','SELECT'),'definer cannot read business data');
select ok(not has_table_privilege('service_role','mcp_private.records','SELECT'),'no direct service-role table grant');
select ok(has_function_privilege('service_role','public.mcp_oauth_store(text,text,text,text,jsonb,integer)','EXECUTE'),'service role can call RPC');
select ok(not exists (
  select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid = 'public.mcp_oauth_store(text,text,text,text,jsonb,integer)'::regprocedure
    and a.privilege_type = 'EXECUTE' and a.grantee not in (p.proowner,'service_role'::regrole)
),'only owner and service role have explicit execute');
set local role anon;
select throws_ok($$select public.mcp_oauth_store(repeat('a',64),'find','Client','fixture')$$,
  '42501','permission denied for function mcp_oauth_store','anonymous RPC denied');
reset role;
set local role authenticated;
select throws_ok($$select public.mcp_oauth_store(repeat('a',64),'find','Client','fixture')$$,
  '42501','permission denied for function mcp_oauth_store','authenticated RPC denied');
reset role;
set local role service_role;
select is(public.mcp_oauth_store(repeat('a',64),'find','Client','fixture'),null::jsonb,'service lookup is scoped');
reset role;
select * from finish();
rollback;
