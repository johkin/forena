begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
create function pg_temp.id(n integer) returns uuid language sql immutable as $$
  select ('97000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,raw_user_meta_data) values
 (pg_temp.id(1),'manager@example.invalid','{"display_name":"A"}'),(pg_temp.id(2),'other@example.invalid','{"display_name":"B"}');
insert into public.organizations(id,slug,name,time_zone) values(pg_temp.id(3),'mcp-test','Test','Europe/Stockholm');
insert into public.organization_members(organization_id,user_id,role) values(pg_temp.id(3),pg_temp.id(1),'admin');
insert into public.sections(id,organization_id,slug,name) values(pg_temp.id(4),pg_temp.id(3),'test','Test');
insert into public.teams(id,organization_id,section_id,slug,name,season) values
 (pg_temp.id(5),pg_temp.id(3),pg_temp.id(4),'a','A','2026'),(pg_temp.id(6),pg_temp.id(3),pg_temp.id(4),'b','B','2026');
insert into public.activity_types(id,organization_id,name,slug,system_category) values(pg_temp.id(7),pg_temp.id(3),'Test','test','session');
create function pg_temp.claim(n integer) returns text language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.id(n),'role','authenticated')::text,true)
$$;
create function pg_temp.approve(n integer, plan jsonb) returns void language sql as $$
 select public.authorize_activity_review(repeat('a',64),pg_temp.id(n),jsonb_build_object('userId',pg_temp.id(1),'clientId','test-client',
 'resource','https://example.invalid/api/mcp','grantId','test-grant','plan',plan),now()+interval '20 minutes')
$$;
insert into public.activities(id,organization_id,team_id,activity_type_id,title,starts_at,ends_at,response_due_at,status)
 values(pg_temp.id(8),pg_temp.id(3),pg_temp.id(5),pg_temp.id(7),'Pass',now()+interval '2 days',
   now()+interval '49 hours',now()+interval '1 day','published');
insert into public.people(id,organization_id,display_name) values(pg_temp.id(10),pg_temp.id(3),'Spelare');
insert into public.memberships(organization_id,person_id,team_id,role,starts_on)
 values(pg_temp.id(3),pg_temp.id(10),pg_temp.id(6),'participant',current_date-2);
create function pg_temp.consent(scopes text) returns void language sql as $$
 select public.mcp_oauth_store(repeat('a',64),'upsert','ChatGPTConsent','test-grant',
 jsonb_build_object('grantId','test-grant','userId',pg_temp.id(1),'clientId','test-client','resource','https://example.invalid/api/mcp',
 'teamId',null,'consentVersion',3,'scope',scopes,'activityPermissions',jsonb_build_array('user.write')),3600)
$$;
create function pg_temp.apply(n integer) returns jsonb language sql as $$
 select public.apply_activity_place_review(repeat('a',64),pg_temp.id(n))
$$;

select set_config('test.occurrences',jsonb_build_array(private.place_activity(a))::text,true)
 from public.activities a where id=pg_temp.id(8);
set local role authenticated;
select pg_temp.claim(1);
select throws_ok($$ select pg_temp.apply(40) $$,'42501',null,'No action from a preview alone');
reset role;
set local role service_role;
select public.mcp_oauth_store(repeat('a',64),'upsert','Grant','test-grant','{}',3600);
select pg_temp.consent('user.write');
select pg_temp.approve(40,jsonb_build_object('action','places','teamId',pg_temp.id(6),'command',
  jsonb_build_object('op','policy','policy',jsonb_build_object('typeId',pg_temp.id(7),'mode','attendance','text','','months',3))));
select pg_temp.approve(41,jsonb_build_object('action','places','teamId',pg_temp.id(5),'occurrences',current_setting('test.occurrences')::jsonb,'command',
  jsonb_build_object('op','offer','activityIds',array[pg_temp.id(8)],'capacity',1,
    'teams',jsonb_build_array(jsonb_build_object('teamId',pg_temp.id(6),'capacity',null)))));
reset role;
set local role authenticated;
select pg_temp.claim(2);
select throws_ok($$ select pg_temp.apply(40) $$,'42501',null,'Only the approving actor may apply');
select pg_temp.claim(1);
select is(pg_temp.apply(40),'{"ok":true}'::jsonb,'Policy applied after authorization');
select is(public.read_activity_places(pg_temp.id(6))#>>'{policies,0,mode}','attendance','Policy visible');
select is(pg_temp.apply(41),'{"ok":true}'::jsonb,'Offer applied after authorization');
select set_config('test.offerId',public.read_activity_places(pg_temp.id(5))#>>'{offers,0,id}',true);
reset role;
set local role service_role;
select pg_temp.approve(42,jsonb_build_object('action','places','teamId',pg_temp.id(6),'occurrences',current_setting('test.occurrences')::jsonb,'command',
  jsonb_build_object('op','confirm','assignments',jsonb_build_array(
    jsonb_build_object('offerId',current_setting('test.offerId')::uuid,'personIds',array[pg_temp.id(10)])))));
select pg_temp.approve(43,jsonb_build_object('action','places','teamId',pg_temp.id(5),'occurrences',current_setting('test.occurrences')::jsonb,
  'command',jsonb_build_object('op','withdraw','offerId',current_setting('test.offerId')::uuid,'personIds',array[pg_temp.id(10)])));
reset role;
set local role authenticated;
select pg_temp.claim(1);
select throws_ok($$ select pg_temp.apply(43) $$,'42501',null,'Withdrawal requires separate RSVP consent');
select throws_ok($$ select pg_temp.apply(42) $$,'42501',null,'Confirmation requires separate RSVP consent');
reset role;
set local role service_role;
select pg_temp.consent('user.write rsvp.invitees');
reset role;
savepoint deadline_change;
update public.activities set response_due_at=now()+interval '20 hours' where id=pg_temp.id(8);
set local role authenticated;
select pg_temp.claim(1);
select throws_ok($$ select pg_temp.apply(42) $$,'40001',null,'Concurrent deadline change prevents approval');
rollback to savepoint deadline_change;
set local role authenticated;
select pg_temp.claim(1);
select is(pg_temp.apply(42),'{"ok":true}'::jsonb,'Selection reserved with RSVP consent');
select is(pg_temp.apply(42),'{"ok":true}'::jsonb,'Replay returns the same receipt');
select is(public.activity_review_receipt(repeat('a',64),pg_temp.id(42)),'{"ok":true}'::jsonb,'Browser reads the saved receipt');
reset role;
select is((select count(*) from private.place_reservations where activity_id=pg_temp.id(8)),1::bigint,'One reservation');
select is((select count(*) from public.invitations where activity_id=pg_temp.id(8)),1::bigint,'One invitation');
set local role authenticated;
select pg_temp.claim(1);
select is(pg_temp.apply(43),'{"ok":true}'::jsonb,'Reviewed withdrawal succeeds');
select is(pg_temp.apply(43),'{"ok":true}'::jsonb,'Repeated withdrawal returns its receipt');
reset role;
select is((select count(*) from public.invitations where activity_id=pg_temp.id(8)),0::bigint,'Guest invitation gone');
select is((select count(*) from public.activities where id=pg_temp.id(8)),1::bigint,'Host activity remains');
update mcp_private.records set payload=payload||'{"revoked":true}' where environment=repeat('a',64) and model='Grant';
set local role authenticated;
select pg_temp.claim(1);
select throws_ok($$ select pg_temp.apply(42) $$,'42501',null,'Revocation blocks even a replay');
select * from finish();
rollback;
