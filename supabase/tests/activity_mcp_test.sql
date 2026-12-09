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
insert into public.activities(id,organization_id,team_id,activity_type_id,title,starts_at,ends_at)
 values(pg_temp.id(8),pg_temp.id(3),pg_temp.id(5),pg_temp.id(7),'Pass',now()-interval '2 days',now()-interval '47 hours');
insert into public.people(id,organization_id,display_name) select pg_temp.id(i),pg_temp.id(3),'Person '||i from generate_series(10,13) i;
insert into public.memberships(organization_id,person_id,team_id,role,starts_on,ends_on) values
 (pg_temp.id(3),pg_temp.id(10),pg_temp.id(5),'participant',current_date-20,current_date-1),
 (pg_temp.id(3),pg_temp.id(11),pg_temp.id(5),'leader',current_date-20,null),
 (pg_temp.id(3),pg_temp.id(13),pg_temp.id(5),'participant',current_date,null);
insert into public.invitations(organization_id,activity_id,person_id,response,responded_at) values(pg_temp.id(3),pg_temp.id(8),pg_temp.id(12),'accepted',now());
create function pg_temp.request_id(n integer) returns uuid language sql stable as $$
 select (left(stamp,8)||'-'||right(stamp,4)||'-7000-8000-'||lpad(n::text,12,'0'))::uuid
 from (select lpad(to_hex(floor(extract(epoch from now())*1000)::bigint),12,'0') stamp) t
$$;
create function pg_temp.claim(n integer) returns text language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.id(n),'role','authenticated')::text,true)
$$;
create function pg_temp.ch(p integer,previous text,wanted text) returns jsonb language sql as $$
 select jsonb_build_array(jsonb_build_object('personId',pg_temp.id(p),'expected',previous,'attendance',wanted))
$$;
create function pg_temp.roster() returns jsonb language sql as $$
 select public.read_activity_attendance(pg_temp.id(5),pg_temp.id(8))->'roster'
$$;
create function pg_temp.approve(n integer, plan jsonb) returns void language sql as $$
 select public.authorize_activity_review(repeat('a',64),pg_temp.id(n),jsonb_build_object('userId',pg_temp.id(1),'clientId','test-client',
 'resource','https://example.invalid/api/mcp','grantId','test-grant','plan',plan),now()+interval '20 minutes')
$$;
set local role authenticated;
select pg_temp.claim(2);
select throws_ok($$select pg_temp.roster()$$,'42501',null,'Unrelated actor cannot read attendance');
reset role;
insert into public.organization_members(organization_id,user_id,role) values(pg_temp.id(3),pg_temp.id(2),'member');
insert into public.team_access_assignments(organization_id,team_id,person_id,access_profile_id)
 select pg_temp.id(3),pg_temp.id(5),p.id,profile.id from public.people p join public.team_access_profiles profile
 on profile.organization_id=p.organization_id and profile.key='attendance_manager'
 where p.organization_id=pg_temp.id(3) and p.user_id=pg_temp.id(2);
insert into public.invitations(organization_id,activity_id,person_id,response,responded_at)
 values(pg_temp.id(3),pg_temp.id(8),pg_temp.id(10),'accepted',now());
set local role authenticated;
select pg_temp.claim(2);
select is(jsonb_array_length(pg_temp.roster()),2,'Attendance manager can see members without revealing other invitation-only guests');
select is(pg_temp.roster()->0->>'rsvp',null::text,'Attendance-only manager cannot see another member’s RSVP');
select throws_ok($$select public.replace_activity_attendance(pg_temp.id(5),pg_temp.id(8),'{}')$$,'42501',null,'A whole-report save cannot overwrite hidden guests');
select pg_temp.claim(1);
select throws_ok($$select public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),'01111111-0000-7000-8000-000000000098',pg_temp.ch(10,'unknown','present'))$$,'22023',null,'Expired requests cannot be replayed after receipt deletion');
select throws_ok($$select public.read_activity_attendance(pg_temp.id(6),pg_temp.id(8))$$,'42501',null,'Foreign activity rejected even if both teams are eligible');
select is(jsonb_array_length(pg_temp.roster()),3,'Historical memberships and invited guests, excluding a later joiner');
select is(pg_temp.roster()->2->>'attendance','unknown','Accepted RSVP starts with unknown presence');
select lives_ok($$select public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(30),pg_temp.ch(12,'unknown','absent'))$$,'Record actual absence separately');
select is(public.read_activity_history(pg_temp.id(5),current_date-3,current_date,'session')->>'unreportedActivityCount','1','History flags a partial report');
select is(public.read_activity_history(pg_temp.id(5),current_date-3,current_date,'session')->'activities'->0->>'attendanceReported','false','History preserves the incomplete-data warning');
select throws_ok($$select public.replace_activity_attendance(pg_temp.id(5),pg_temp.id(8),'{}',(public.read_activity_attendance(pg_temp.id(5),pg_temp.id(8))->>'reportedAt')::timestamptz,true,'outdated')$$,'40001',null,'Changed roster blocks the web save');
select is(pg_temp.roster()->2->>'rsvp','accepted','RSVP remains unchanged');
select is(pg_temp.roster()->0->>'attendance','unknown','Omitted person remains unknown');
select is(pg_temp.roster()->2->>'attendance','absent','Explicit absence reported');
select lives_ok($$select public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(31),pg_temp.ch(12,'absent','present'))$$,'Correct the report');
select is(public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(30),pg_temp.ch(12,'unknown','absent'))->>'alreadySaved','true','Retry returns receipt after a later correction');
select is(pg_temp.roster()->2->>'attendance','present','Retry preserves the later correction');
select throws_ok($$select public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(32),
 pg_temp.ch(10,'unknown','present')||pg_temp.ch(13,'unknown','present'))$$,'40001',null,'Ineligible person rejects the whole save');
select is(pg_temp.roster()->0->>'attendance','unknown','No partial changes on error');
select throws_ok($$select public.replace_activity_attendance(pg_temp.id(5),pg_temp.id(8),'{}',null,true)$$,'40001',null,'Stale whole-report web save rejected');
select lives_ok($$select public.replace_activity_attendance(pg_temp.id(5),pg_temp.id(8),array[pg_temp.id(10)],
 (public.read_activity_attendance(pg_temp.id(5),pg_temp.id(8))->>'reportedAt')::timestamptz,true)$$,'Full web report after re-reading');
select is(pg_temp.roster()->2->>'attendance','absent','Legacy complete-report semantics retained');
select lives_ok($$select public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(33),pg_temp.ch(12,'absent','unknown'))$$,'Explicitly withdraw an assessment');
select is(pg_temp.roster()->2->>'attendance','unknown','Reversal keeps a genuinely unknown status');
select is((select item->>'attendance' from jsonb_array_elements(public.read_activity_history(pg_temp.id(5),current_date-3,current_date,'session')->'records') item
 where item->>'personId'=pg_temp.id(12)::text),'unreported','Historical RSVP does not turn an unknown mark into absence');
select is(public.read_activity_attendance(pg_temp.id(5),pg_temp.id(8))->>'partial','false','Reopened reports retain full-report defaults');
select pg_temp.claim(2);
select lives_ok($$select public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(35),pg_temp.ch(11,'absent','present'))$$,'Attendance manager corrects a visible person');
select is(public.read_activity_attendance(pg_temp.id(5),pg_temp.id(8))->>'needsReview','true','An unknown guest still needs review after a permitted correction');
select pg_temp.claim(1);
select is(public.read_activity_history(pg_temp.id(5),current_date-3,current_date,'session')->>'unreportedActivityCount','1','Reopened report is still incomplete in history');
select lives_ok($$select public.create_team_activities(pg_temp.id(5),pg_temp.id(7),'{"title":"Webbaktivitet"}',
 '[{"startsAt":"2030-03-10T17:00Z","endsAt":"2030-03-10T18:00Z"}]')$$,'Ordinary editor creates a single uninvited activity with its own role');
select ok(not has_function_privilege('authenticated','public.authorize_activity_review(text,uuid,jsonb,timestamptz)','EXECUTE'),'Browser and MCP session cannot mint an approval');
select throws_ok($$select public.apply_activity_review(repeat('a',64),pg_temp.id(40))$$,'42501',null,'No write from preview alone');

reset role;
set local role service_role;
select public.mcp_oauth_store(repeat('a',64),'upsert','Grant','test-grant','{}',3600);
select public.mcp_oauth_store(repeat('a',64),'upsert','ChatGPTConsent','test-grant',
 jsonb_build_object('grantId','test-grant','userId',pg_temp.id(1),'clientId','test-client','resource','https://example.invalid/api/mcp',
 'teamId',null,'consentVersion',2,'scope','activities.manage','activityPermissions',jsonb_build_array('activities.manage')),3600);
select set_config('test.plan',jsonb_build_object('action','create','teamId',pg_temp.id(5),'timeZone','Europe/Stockholm',
 'fields',jsonb_build_object('title','Serie','activityTypeId',pg_temp.id(7),'location','Hall','description',''),
 'occurrences','[{"startsAt":"2030-03-24T17:00Z","endsAt":"2030-03-24T18:00Z"},{"startsAt":"2030-03-31T16:00Z","endsAt":"2030-03-31T17:00Z"}]'::jsonb,
 'recurrence','{"startsOn":"2030-03-24","endsOn":"2030-03-31","rule":{"frequency":"weekly"}}'::jsonb)::text,true);
select pg_temp.approve(40,current_setting('test.plan')::jsonb);
select pg_temp.approve(41,jsonb_set(current_setting('test.plan')::jsonb,'{occurrences,1,endsAt}','"2030-03-30T12:00Z"'));
set local role authenticated;
select pg_temp.claim(2);
select throws_ok($$select public.apply_activity_review(repeat('a',64),pg_temp.id(40))$$,'42501',null,'Approval cannot be used by another actor');
select pg_temp.claim(1);
select throws_ok($$select public.apply_activity_review(repeat('a',64),pg_temp.id(41))$$,'23514',null,'Invalid second occurrence rolls back the transaction');
select is((select count(*)::int from public.activity_series where team_id=pg_temp.id(5)),0,'No orphaned series');
select set_config('test.result',public.apply_activity_review(repeat('a',64),pg_temp.id(40))::text,true);
select is(jsonb_array_length(current_setting('test.result')::jsonb->'activities'),2,'Both occurrences persisted');
select is(public.apply_activity_review(repeat('a',64),pg_temp.id(40)),current_setting('test.result')::jsonb,'Retry returns original receipt');
select is((select count(*)::int from public.activities where series_id is not null and team_id=pg_temp.id(5)),2,'No duplicate occurrences');
select is((select count(*)::int from public.invitations where activity_id<>pg_temp.id(8) and organization_id=pg_temp.id(3)),0,'Creation sends no invitations');
-- Exercise the same approved mutation RPC for both scopes, including the
-- canonical exception preserved by a subsequent series edit and removal.
reset role;
create function pg_temp.modify_plan(verb text, span text, occurrence_index integer) returns jsonb language plpgsql as $$
declare target uuid:=(current_setting('test.result')::jsonb->'activities'->occurrence_index->>'id')::uuid;
 a public.activities; fields jsonb; preview jsonb; occurrences jsonb; ids uuid[];
begin
 select * into strict a from public.activities where id=target;
 fields:=jsonb_build_object('title','Ändring '||span,'description','','location','Hall','activityTypeId',a.activity_type_id,
   'startsAt',a.starts_at,'endsAt',a.ends_at,'gatheringAt',a.gathering_at);
 if span='following' then
   if verb='update' then preview:=public.edit_activity_series_from(a.id,fields,true);
   else preview:=public.delete_activity_series_from(a.id,true); end if;
   occurrences:=preview->'activities';
 else occurrences:=jsonb_build_array(jsonb_build_object('id',a.id)); end if;
 select array_agg((o->>'id')::uuid) into ids from jsonb_array_elements(occurrences) o;
 return jsonb_build_object('action',verb,'extent',span,'seriesId',a.series_id,'teamId',a.team_id,'activityId',target,
   'timeZone','Europe/Stockholm','occurrences',occurrences,'fields',fields,'version',a.updated_at,
   'seriesToken',preview->>'token','effects',public.activity_review_effects(a.team_id,ids));
end $$;
select pg_temp.approve(43,pg_temp.modify_plan('update','occurrence',1));
set local role authenticated;
select lives_ok($$select public.apply_activity_review(repeat('a',64),pg_temp.id(43))$$,'Edit one approved occurrence');
select is((select count(*)::int from public.activities where team_id=pg_temp.id(5) and series_exception),1,'One explicit exception');
reset role;
select pg_temp.approve(44,pg_temp.modify_plan('update','following',0));
set local role authenticated;
select is(public.apply_activity_review(repeat('a',64),pg_temp.id(44))->>'skipped','1','Canonical series edit preserves exception');
reset role;
select pg_temp.approve(45,pg_temp.modify_plan('delete','following',0));
set local role authenticated;
select is(public.apply_activity_review(repeat('a',64),pg_temp.id(45))->>'deleted','1','Canonical series removal includes exactly one occurrence');
reset role;
select pg_temp.approve(46,pg_temp.modify_plan('delete','occurrence',1));
set local role authenticated;
select is(public.apply_activity_review(repeat('a',64),pg_temp.id(46)),'"deleted"'::jsonb,'Remove the individual exception after distinct approval');
select is(public.apply_activity_review(repeat('a',64),pg_temp.id(46)),'"deleted"'::jsonb,'Repeat after removal returns receipt');
set local role service_role;
select pg_temp.approve(42,current_setting('test.plan')::jsonb);
select public.mcp_oauth_store(repeat('a',64),'destroy','Grant','test-grant');
set local role authenticated;
select throws_ok($$select public.apply_activity_review(repeat('a',64),pg_temp.id(42))$$,'42501',null,'Revocation stops a pending approved request');
reset role;
insert into private.attendance_save_receipts(activity_id,actor,request_id,changes,expires_at)
 select pg_temp.id(8),pg_temp.id(1),pg_temp.request_id(n),'[]'::jsonb,now()+interval '24 hours' from generate_series(1000,1255) n;
set local role authenticated;
select throws_ok($$select public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(34),pg_temp.ch(12,'unknown','present'))$$,
 '54000',null,'Ordinary writes respect the bounded per-actor/activity receipt budget');
select is(public.save_activity_attendance_marks(pg_temp.id(5),pg_temp.id(8),pg_temp.request_id(30),pg_temp.ch(12,'unknown','absent'))->>'alreadySaved','true','An existing receipt remains usable at the budget');
select * from finish();
rollback;
