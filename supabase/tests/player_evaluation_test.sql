begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
set local time zone 'Europe/Stockholm';
create function pg_temp.key(n integer) returns uuid language sql immutable as $$
  select md5('evaluation-' || n)::uuid
$$;
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.key(n), n||'@invite.test', jsonb_build_object('display_name','Guardian '||n)
from generate_series(1,3) n;
insert into public.organizations(id,slug,name,time_zone)
values(pg_temp.key(3),'invitation-test','Testklubben','Europe/Stockholm');
insert into public.organization_members(organization_id,user_id,role)
select pg_temp.key(3),pg_temp.key(n),case when n=1 then 'admin' else 'member' end from generate_series(1,3) n;
insert into public.sections(id,organization_id,slug,name)
values(pg_temp.key(4),pg_temp.key(3),'fotboll','Fotboll');
insert into public.teams(id,organization_id,section_id,slug,name,season)
values(pg_temp.key(5),pg_temp.key(3),pg_temp.key(4),'home','F2016','2026'),
      (pg_temp.key(6),pg_temp.key(3),pg_temp.key(4),'host','F2015','2026');
insert into public.activity_types(id,organization_id,name,slug,system_category)
values(pg_temp.key(7),pg_temp.key(3),'Träning','traning','session');
insert into public.people(id,organization_id,display_name)
select pg_temp.key(n),pg_temp.key(3),'Child '||n from generate_series(10,13) n;
insert into public.memberships(organization_id,team_id,person_id,role)
select pg_temp.key(3),pg_temp.key(case when n=13 then 6 else 5 end),pg_temp.key(n),'participant'
from generate_series(10,13) n;
insert into public.memberships(organization_id,team_id,person_id,role)
select pg_temp.key(3),pg_temp.key(5),id,'leader' from public.people where user_id=pg_temp.key(2);
insert into public.activities(id,organization_id,team_id,activity_type_id,title,starts_at,ends_at,location)
values(pg_temp.key(20),pg_temp.key(3),pg_temp.key(5),pg_temp.key(7),'Träning',now()+interval '1 day',now()+interval '25 hours','Plan');
insert into public.invitations(organization_id,activity_id,person_id,activity_role,response,responded_at)
values(pg_temp.key(3),pg_temp.key(20),pg_temp.key(13),'participant','accepted',now());

create function pg_temp.actor(n int) returns void language sql as $$
 select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.key(n),'role','authenticated')::text,true)
$$;
create function pg_temp.save(fields jsonb) returns jsonb language sql as $$
 select public.player_evaluation(pg_temp.key(5),jsonb_build_object('revision',public.player_evaluation(pg_temp.key(5))->'revision') || fields)
$$;
create function pg_temp.grade(n numeric) returns jsonb language sql as $$
 select pg_temp.save(jsonb_build_object('scores',jsonb_build_array(jsonb_build_object('personId',pg_temp.key(10),'metricId',pg_temp.key(15),'value',n))))
$$;
set local role authenticated;
select pg_temp.actor(1);
select is(public.player_evaluation(pg_temp.key(5))->>'enabled','false','starts disabled');
select is(pg_temp.save('{"enabled":true}')->>'enabled','true','admin activates');
select is(public.player_evaluation(pg_temp.key(6))->>'enabled','false','isolated teams');
select is(pg_temp.save(jsonb_build_object('enabled',true,'defaultGroups',3,'threshold',0,'metrics',
 jsonb_build_array(jsonb_build_object('id',pg_temp.key(15),'kind','ability','name','Tempo'))))->>'threshold','0','configure');
select pg_temp.actor(2);
select is(pg_temp.grade(0)#>>'{scores,0,value}','0','leader can grade');
select is(pg_temp.grade(10)#>>'{scores,0,value}','10','upper bound');
select throws_ok('select pg_temp.grade(11)','23514',null,'reject out of range');
select throws_ok('select pg_temp.grade(2.5)','22P02',null,'reject fractions');
select throws_ok($$select pg_temp.save('{"enabled":false,"confirmDeletion":true}')$$,'42501',null,'leader cannot disable');
select throws_ok($$select public.player_evaluation(pg_temp.key(5),'{"scores":[],"revision":null}')$$,'PT409',null,'stale score rejected');
select is(public.player_evaluation(pg_temp.key(5))#>>'{scores,0,value}','10','rollback preserves score');
select is(public.player_evaluation(pg_temp.key(5),null,pg_temp.key(20))->'accepted',jsonb_build_array(pg_temp.key(13)),'include borrowed player');
select throws_ok($$select pg_temp.save(jsonb_build_object('scores',jsonb_build_array(
  jsonb_build_object('personId',pg_temp.key(13),'metricId',pg_temp.key(15),'value',6))))$$,
  '42501',null,'cannot grade a player from a different roster');
select throws_ok('select public.player_evaluation(pg_temp.key(6))','42501',null,'leader access is team scoped');
select pg_temp.actor(3);
select throws_ok('select public.player_evaluation(pg_temp.key(5))','42501',null,'member cannot read');
select pg_temp.actor(1);
select is(pg_temp.save(jsonb_build_object('enabled',true,'defaultGroups',2,'threshold',10,'metrics',
 jsonb_build_array(jsonb_build_object('id',pg_temp.key(15),'kind','development','name','Initiativ'))))#>>'{scores,0,value}',
 '10','rename and change type keep score');
select throws_ok($$select pg_temp.save('{"enabled":true,"confirmDeletion":true,"metrics":[],"defaultGroups":2,"threshold":11}')$$,
 '23514',null,'invalid threshold rolls back');
select throws_ok($$select pg_temp.save('{"enabled":true,"metrics":[],"defaultGroups":2,"threshold":7}')$$,'23514',null,'confirm deletion');
select throws_ok($$select pg_temp.save('{"enabled":false}')$$,'23514',null,'confirm disable');
select is(pg_temp.save('{"enabled":true,"confirmDeletion":true,"metrics":[],"defaultGroups":2,"threshold":7}')->'scores',
 '[]'::jsonb,'confirmed metric removal cascades to scores');
select is(pg_temp.save(jsonb_build_object('enabled',true,'defaultGroups',2,'threshold',7,'metrics',
 jsonb_build_array(jsonb_build_object('id',pg_temp.key(15),'kind','ability','name','Tempo'))))->'scores',
 '[]'::jsonb,'new metric has no grades');
select is(pg_temp.grade(7)#>>'{scores,0,value}','7','admin can grade without leader membership');
select is(pg_temp.save('{"enabled":false,"confirmDeletion":true}')->'scores','[]'::jsonb,'remove scores');
select is(pg_temp.save('{"enabled":true}')->'metrics','[]'::jsonb,'fresh activation');
select is(public.player_evaluation(pg_temp.key(5),null,pg_temp.key(20))->'accepted',jsonb_build_array(pg_temp.key(13)),'invitation unchanged');
select * from finish();
rollback;
