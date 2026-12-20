begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-000000000001', 'manager-a@example.se', '{"display_name":"Manager A"}'),
  ('a0000000-0000-0000-0000-000000000002', 'guardian-a@example.se', '{"display_name":"Guardian A"}'),
  ('a0000000-0000-0000-0000-000000000003', 'member-b@example.se', '{"display_name":"Member B"}'),
  ('a0000000-0000-0000-0000-000000000004', 'admin@example.se', '{"display_name":"Admin"}');

insert into public.organizations (id, slug, name)
values ('a1000000-0000-0000-0000-000000000001', 'rotation-calendar', 'Rotation calendar');

insert into public.organization_members (organization_id, user_id, role) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'member'),
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 'member'),
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003', 'member'),
  ('a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004', 'admin');

insert into public.sections (id, organization_id, slug, name)
values ('a2000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'fotboll', 'Fotboll');

insert into public.teams (id, organization_id, section_id, slug, name, season) values
  ('a3000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'team-a', 'Team A', '2026'),
  ('a3000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'team-b', 'Team B', '2026');

insert into public.team_access_assignments (organization_id, team_id, person_id, access_profile_id)
select
  'a1000000-0000-0000-0000-000000000001',
  'a3000000-0000-0000-0000-000000000001',
  person.id,
  profile.id
from public.people person
join public.team_access_profiles profile
  on profile.organization_id = person.organization_id
 and profile.key = 'team_admin'
where person.organization_id = 'a1000000-0000-0000-0000-000000000001'
  and person.user_id = 'a0000000-0000-0000-0000-000000000001';

insert into public.activity_types (id, organization_id, name, slug, system_category)
values ('a4000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'Träning', 'traning', 'session');

insert into public.people (id, organization_id, user_id, display_name) values
  ('a5000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', null, 'Elsa'),
  ('a5000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003', 'Member B')
-- Organization membership already creates the user's person via a trigger.
on conflict (organization_id, user_id) do update
  set id = excluded.id, display_name = excluded.display_name;

insert into public.person_guardians (organization_id, person_id, guardian_user_id)
values ('a1000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002');

insert into public.memberships (organization_id, person_id, team_id, role) values
  ('a1000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', 'participant'),
  ('a1000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000002', 'participant');

insert into public.activities (id, organization_id, team_id, activity_type_id, title, starts_at, ends_at, location) values
  ('a6000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', 'Activity A', now() + interval '1 day', now() + interval '1 day 1 hour', ''),
  ('a6000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000001', 'Activity B', now() + interval '1 day', now() + interval '1 day 1 hour', 'Plan 2');

insert into public.invitations (organization_id, activity_id, person_id, response, responded_at, response_comment) values
  ('a1000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 'declined', now(), 'Private family comment A'),
  ('a1000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-000000000002', 'accepted', now(), 'Private comment B');

insert into public.people(id,organization_id,display_name)
values ('a5000000-0000-0000-0000-000000000003','a1000000-0000-0000-0000-000000000001','Tilda');
insert into public.memberships(organization_id,person_id,team_id,role)
values ('a1000000-0000-0000-0000-000000000001','a5000000-0000-0000-0000-000000000003','a3000000-0000-0000-0000-000000000001','participant');
insert into public.invitations (organization_id, activity_id, person_id, response, responded_at) values
  ('a1000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-000000000001', 'declined', now()),
  ('a1000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-000000000003', 'accepted', now()),
  ('a1000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000003', 'accepted', now());

select ok(not has_function_privilege('anon','public.read_rotation_calendar(uuid,date)','execute'),'Anonymous access denied');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
create temp table week as select public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001',current_date) as activities;
select is(jsonb_array_length(activities),2,'One row per activity, including home team') from week;
select is(jsonb_array_length(activities->1->'players'),2,'Two home players, excludes host player') from week;
select is(activities->1->'players'->0->>'response','declined','Declined invitation is retained') from week;
select is(activities->1->>'location','Plan 2','Location can be read') from week;
select ok(activities::text not like '%Private%' and activities::text not like '%Member B%','No comments or host roster') from week;
select is(jsonb_array_length(public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001')),2,'Both activities in signal facts');
select is(jsonb_array_length(public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001')->1->'players'),1,'Only accepted players in signal facts');
select ok(not public.has_team_permission('a3000000-0000-0000-0000-000000000002','attendance.manage'),'Home coach cannot manage host attendance');
select throws_ok($q$select public.read_rotation_calendar('a3000000-0000-0000-0000-000000000002', current_date)$q$,'42501',null,'No host team details');
reset role;

update public.activities set activity_type_id=(select id from public.activity_types where slug='arbetspass' and organization_id is null)
where id='a6000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(jsonb_array_length(public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001',current_date)),1,'External duty shifts excluded');
reset role;

update public.activities set activity_type_id=(select id from public.activity_types where slug='match-tavling' and organization_id is null)
where id='a6000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(jsonb_array_length(public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001',current_date)),2,'External shared match type included');
reset role;

update public.activities set activity_type_id=(select id from public.activity_types where slug='traning' and organization_id is null)
where id='a6000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(jsonb_array_length(public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001',current_date)),2,'External shared session type included');
reset role;

delete from public.invitations where activity_id='a6000000-0000-0000-0000-000000000002' and person_id='a5000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001',current_date)->1->'players'->0->>'name','Tilda','Withdrawn invitation disappears, second player remains');
reset role;
delete from public.invitations where activity_id='a6000000-0000-0000-0000-000000000002' and person_id='a5000000-0000-0000-0000-000000000003';
set local role authenticated;
select is(jsonb_array_length(public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001',current_date)),1,'External activity disappears without home invitations');
select set_config('request.jwt.claims','{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}',true);
select throws_ok($q$select public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001', current_date)$q$,'42501',null,'Guardian cannot read team calendar');
select throws_ok($q$select public.read_rotation_calendar('a3000000-0000-0000-0000-000000000001')$q$,'42501',null,'Guardian cannot read conflict facts');
select * from finish();
rollback;
