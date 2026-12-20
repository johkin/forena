begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
set local time zone 'Europe/Stockholm';

-- Give fixture IDs readable names. The two leaders have rights in one team
-- each, and each guardian can represent exactly one of the children.
create function pg_temp.fixture(label text) returns uuid language sql immutable as $$
  select md5('rotation-test-' || label)::uuid
$$;
create function pg_temp.login(account text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object(
    'sub', pg_temp.fixture(account), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.monday(n integer) returns date language sql stable as $$
  select date_trunc('week', now())::date + (n + 1) * 7
$$;

insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.fixture(account), account || '@rotation.test', now(), jsonb_build_object('display_name', account)
from unnest(array['home-leader', 'host-leader', 'elsa-parent', 'tilda-parent', 'mira-parent', 'outsider']) account;

insert into public.organizations(id, slug, name)
values (pg_temp.fixture('club'), 'rotation-test', 'Rotationsklubben');
insert into public.organization_members(organization_id, user_id, role)
select pg_temp.fixture('club'), id, 'member'
from auth.users where email like '%@rotation.test' and id <> pg_temp.fixture('outsider');
insert into public.sections(id, organization_id, slug, name)
values (pg_temp.fixture('section'), pg_temp.fixture('club'), 'fotboll', 'Fotboll');
insert into public.teams(id, organization_id, section_id, slug, name, season)
values (pg_temp.fixture('home'), pg_temp.fixture('club'), pg_temp.fixture('section'), 'home', 'F2016', '2026'),
       (pg_temp.fixture('host'), pg_temp.fixture('club'), pg_temp.fixture('section'), 'host', 'F2015', '2026');
insert into public.team_access_assignments(organization_id, team_id, person_id, access_profile_id)
select p.organization_id, t.id, p.id, profile.id
from public.teams t
join public.people p on p.organization_id = t.organization_id and p.user_id = pg_temp.fixture(t.slug || '-leader')
join public.team_access_profiles profile on profile.organization_id = t.organization_id and profile.key = 'team_admin'
where t.organization_id = pg_temp.fixture('club');

insert into public.people(id, organization_id, display_name)
select pg_temp.fixture(child), pg_temp.fixture('club'), initcap(child)
from unnest(array['elsa', 'tilda', 'mira', 'sara']) child;
insert into public.person_guardians(organization_id, person_id, guardian_user_id)
select pg_temp.fixture('club'), pg_temp.fixture(child), pg_temp.fixture(child || '-parent')
from unnest(array['elsa', 'tilda', 'mira']) child;
insert into public.memberships(organization_id, person_id, team_id, role)
select pg_temp.fixture('club'), pg_temp.fixture(child), pg_temp.fixture('home'), 'participant'
from unnest(array['elsa', 'tilda', 'mira', 'sara']) child;
insert into public.team_groups(id, organization_id, team_id, name)
values (pg_temp.fixture('group'), pg_temp.fixture('club'), pg_temp.fixture('home'), 'Rotation');
insert into public.team_group_members(organization_id, group_id, person_id)
select pg_temp.fixture('club'), pg_temp.fixture('group'), pg_temp.fixture(child)
from unnest(array['elsa', 'tilda', 'mira']) child;

insert into public.activity_types(id, organization_id, name, slug, system_category)
values (pg_temp.fixture('training'), pg_temp.fixture('club'), 'Träning', 'traning', 'session');
insert into public.activities(
  id, organization_id, team_id, activity_type_id, title, starts_at, ends_at, location,
  status, invitation_audience_kind, invitation_send_at, response_due_at
)
select pg_temp.fixture('session-' || n || '-' || d), pg_temp.fixture('club'), pg_temp.fixture('host'),
       pg_temp.fixture('training'), 'Träning ' || n || '-' || d,
       pg_temp.monday(n) + d + time '18:00', pg_temp.monday(n) + d + time '19:00', 'Plan A',
       'published', 'players', now() - interval '1 minute', pg_temp.monday(n) + time '12:00'
from generate_series(1, 4) n cross join unnest(array[1, 3]) d;

-- Capture generated keys between role changes. No privileged test helper
-- participates in the RPC calls.
create temporary table keys(label text primary key, id uuid not null);
grant select on keys to authenticated;
create function pg_temp.saved(label text) returns uuid language sql stable as $$
  select k.id from pg_temp.keys k where k.label = $1
$$;
create function pg_temp.offer(n integer) returns void language sql as $$
  select public.command_rotation(pg_temp.fixture('host'), jsonb_build_object(
    'op', 'offer', 'homeTeamId', pg_temp.fixture('home'),
    'firstId', pg_temp.fixture('session-' || n || '-1'),
    'secondId', pg_temp.fixture('session-' || n || '-3'), 'capacity', 2, 'enabled', true))
$$;
create function pg_temp.update_offer(n integer, revision integer, capacity integer, enabled boolean)
returns void language sql as $$
  select public.command_rotation(pg_temp.fixture('host'), jsonb_build_object(
    'op', 'updateOffer', 'weekId', pg_temp.saved('week-' || n),
    'revision', revision, 'capacity', capacity, 'enabled', enabled))
$$;
create function pg_temp.plan_change(op text, revision integer, data jsonb default '{}')
returns void language sql as $$
  select public.command_rotation(pg_temp.fixture('home'), jsonb_build_object(
    'op', op, 'periodId', pg_temp.saved('period'), 'revision', revision) || data)
$$;
create function pg_temp.assign(n integer, revision integer, variadic children text[]) returns void language sql as $$
  select pg_temp.plan_change('assign', revision, jsonb_build_object(
    'weekId', pg_temp.saved('week-' || n),
    'personIds', (select jsonb_agg(pg_temp.fixture(child)) from unnest(children) child)))
$$;
create function pg_temp.workspace() returns jsonb language sql as $$
  select public.read_rotation(pg_temp.fixture('home'))
$$;

set local role authenticated;
select pg_temp.login('outsider');
select throws_ok($$select pg_temp.workspace()$$, '42501', null, 'A foreign user cannot read the club');
select throws_ok($$select * from private.rotation_periods$$, '42501', null, 'Direct period access is denied');
select pg_temp.login('home-leader');
select throws_ok($$select pg_temp.offer(1)$$, '42501', null, 'Only the host can offer its sessions');
select pg_temp.login('host-leader');
select pg_temp.offer(n) from generate_series(1, 4) n;
reset role;
insert into keys select 'week-' || n, w.id
from generate_series(1, 4) n join private.rotation_weeks w on w.week_start = pg_temp.monday(n)
where w.home_team_id = pg_temp.fixture('home');

set local role authenticated;
select pg_temp.update_offer(4, 1, 1, false);
select is(public.read_rotation(pg_temp.fixture('host')) #>> '{offers,3,enabled}', 'false',
  'AK-004 the host can disable inclusion in future invitation batches');
select throws_ok($$select pg_temp.update_offer(4, 1, 1, true)$$, '40001', null,
  'A stale offer cannot reactivate invitations');
select pg_temp.login('home-leader');
select public.command_rotation(pg_temp.fixture('home'), jsonb_build_object(
  'op', 'create', 'groupId', pg_temp.fixture('group'), 'name', 'Period 1',
  'weekIds', jsonb_build_array(pg_temp.saved('week-1'), pg_temp.saved('week-2'), pg_temp.saved('week-3'))));
reset role;
insert into keys select 'period', period_id from private.rotation_weeks where id = pg_temp.saved('week-1');

-- Removing Elsa from the subgroup and adding Sara must not change the snapshot.
delete from public.team_group_members where group_id = pg_temp.fixture('group') and person_id = pg_temp.fixture('elsa');
insert into public.team_group_members(organization_id, group_id, person_id)
values (pg_temp.fixture('club'), pg_temp.fixture('group'), pg_temp.fixture('sara'));
set local role authenticated;
select pg_temp.login('home-leader');
select is((select array_agg(member->>'name' order by member->>'name')
           from jsonb_array_elements(pg_temp.workspace() #> '{periods,0,members}') member),
  array['Elsa','Mira','Tilda'], 'AK-001 the period keeps the original participants');
select throws_ok($$select pg_temp.assign(1, 1, 'sara')$$, '23514', null,
  'AK-001 a new subgroup member has no automatic access to the period');
select throws_ok($$select pg_temp.assign(1, 1, 'elsa', 'tilda', 'mira')$$, '23514', null,
  'AK-002 an overbooked week is rejected');
select pg_temp.assign(1, 1, 'elsa', 'mira');
select is(jsonb_array_length(pg_temp.workspace() #> '{periods,0,weeks,0,assignments}'), 2,
  'AK-002 two places can be filled');
select pg_temp.login('host-leader');
select throws_ok($$select pg_temp.update_offer(1, 2, 1, true)$$, '23514', null,
  'AK-002 a host cannot reduce the capacity below current occupancy');
select pg_temp.login('home-leader');
select throws_ok($$select pg_temp.plan_change('member', 2,
  jsonb_build_object('personId', pg_temp.fixture('elsa'), 'active', false))$$, '23514', null,
  'AK-001 removing a period member requires explicitly clearing future assignments first');
select throws_ok($$select pg_temp.assign(1, 1, 'tilda')$$, '40001', null, 'A stale plan cannot overwrite another edit');
select pg_temp.assign(1, 2, 'elsa');
select pg_temp.assign(2, 3, 'tilda');
select pg_temp.assign(3, 4, 'mira');
select pg_temp.login('elsa-parent');
select is(pg_temp.workspace()->'family', '[]'::jsonb, 'AK-003 nobody sees their draft assignments');
select throws_ok($$select pg_temp.plan_change('publish', 5)$$, '42501', null, 'Families cannot publish');
reset role;
select is((select count(*) from public.notification_outbox where type = 'rotation_update'), 0::bigint,
  'AK-003 draft edits never notify families');

set local role authenticated;
select pg_temp.login('home-leader');
select pg_temp.plan_change('publish', 5);
select pg_temp.login('elsa-parent');
select ok(pg_temp.workspace() @> '{"periods":[],"players":[],"offers":[],"groups":[],"family":[
  {"person":{"name":"Elsa"},"host":{"name":"F2015"},"sessions":[{"title":"Träning 1-1","location":"Plan A"},
  {"title":"Träning 1-3","location":"Plan A"}]}]}'::jsonb
  and (pg_temp.workspace() #>> '{family,0,sessions,0,startsAt}')::timestamptz = pg_temp.monday(1) + 1 + time '18:00',
  'AK-003 the family sees the published host, location, dates and both training sessions');
select ok(jsonb_array_length(pg_temp.workspace()->'family') = 1
  and jsonb_array_length(pg_temp.workspace() #> '{family,0,options}') = 2
  and pg_temp.workspace()::text !~ '(Mira|Tilda|attendance|response)'
  and position(pg_temp.fixture('tilda')::text in pg_temp.workspace()::text) = 0,
  'AK-014 options hide other families and the leader overview');
reset role;
select is((select count(distinct user_id) from public.notification_outbox
           where type = 'rotation_update' and payload->>'reason' = 'assigned'
             and message->>'url' = '/o/rotation-test/t/home/rotation'),
  3::bigint, 'AK-003 each family gets a link to the published schedule');
insert into keys select lower(p.display_name), a.id
from private.rotation_assignments a join public.people p on p.id = a.person_id
where a.withdrawn_at is null and p.organization_id = pg_temp.fixture('club');

-- Send all six scheduled invitations. Only one of Elsa's two commitments
-- overlaps the proposed week. The second ends exactly as a session starts.
set local request.jwt.claims = '{}';
select public.queue_due_activity_invitations();
update public.invitations set response = 'accepted', responded_at = now(), response_comment = 'Private answer'
where organization_id = pg_temp.fixture('club');
insert into public.activities(id, organization_id, team_id, activity_type_id, title, starts_at, ends_at, status)
select pg_temp.fixture(title), pg_temp.fixture('club'), pg_temp.fixture('home'), pg_temp.fixture('training'),
       title, pg_temp.monday(2) + 1 + start_time, pg_temp.monday(2) + 1 + end_time, 'published'
from (values ('Overlap', time '18:30', time '19:30'), ('Before', time '17:00', time '18:00')) t(title, start_time, end_time);
insert into public.invitations(organization_id, activity_id, person_id, response, responded_at)
select pg_temp.fixture('club'), pg_temp.fixture(title), pg_temp.fixture('elsa'), 'accepted', now()
from unnest(array['Overlap', 'Before']) title;

create function pg_temp.propose(offered text, requested text) returns void language sql as $$
  select public.command_rotation(pg_temp.fixture('home'), jsonb_build_object(
    'op', 'propose', 'offeredId', pg_temp.saved(offered), 'requestedId', pg_temp.saved(requested)))
$$;
create function pg_temp.accept_proposal(key text) returns void language sql as $$
  select public.command_rotation(pg_temp.fixture('home'), jsonb_build_object('op', 'accept', 'swapId', pg_temp.saved(key)))
$$;

set local role authenticated;
select pg_temp.login('elsa-parent');
select ok(jsonb_array_length(pg_temp.workspace() #> '{family,0,options,0,conflicts}') = 1
  and pg_temp.workspace() #>> '{family,0,options,0,conflicts,0,activity,title}' = 'Overlap'
  and pg_temp.workspace() #>> '{family,0,options,0,conflicts,0,sessionId}' = pg_temp.fixture('session-2-1')::text,
  'AK-008 a pre-swap warning identifies both overlapping activities, excluding adjacent times');
select throws_ok($$select pg_temp.propose('tilda', 'mira')$$, '42501', null,
  'A guardian cannot make an offer on behalf of another family');
select pg_temp.propose('elsa', 'tilda');
select is(pg_temp.workspace() #>> '{family,0,assignmentId}', pg_temp.saved('elsa')::text,
  'AK-006 one acceptance does not change the schedule');
reset role;
select results_eq($$select user_id from public.notification_outbox where type = 'rotation_update'
                  and payload->>'reason' = 'proposed'$$,
  array[pg_temp.fixture('tilda-parent')], 'Only the requested family gets the proposal');
set local role authenticated;
select pg_temp.propose('elsa', 'mira');
reset role;
insert into keys select 'swap-' || lower(p.display_name), s.id
from private.rotation_swaps s join private.rotation_assignments a on a.id = s.requested_id
join public.people p on p.id = a.person_id where s.offered_id = pg_temp.saved('elsa');

-- Close a single reply deadline after the proposal. An unusable invitation
-- must reject the entire swap including the other three invitations.
select pg_temp.login('host-leader');
update public.activities set response_due_at = now() - interval '30 seconds'
where id = pg_temp.fixture('session-2-3');
set local role authenticated;
select pg_temp.login('tilda-parent');
select throws_ok($$select pg_temp.accept_proposal('swap-tilda')$$, '23514', null,
  'AK-007 one closed deadline prevents a partial swap');
reset role;
select ok((select count(*) from private.rotation_assignments where withdrawn_at is null
           and id in (pg_temp.saved('elsa'), pg_temp.saved('tilda'))) = 2
  and (select count(*) from public.invitations i join public.activities a on i.activity_id = a.id
       where a.team_id = pg_temp.fixture('host') and i.response = 'accepted') = 6,
  'AK-007 original assignments and answers survive a failed swap');
select pg_temp.login('host-leader');
update public.activities set response_due_at = pg_temp.monday(2) + time '12:00'
where id = pg_temp.fixture('session-2-3');

set local role authenticated;
select pg_temp.login('tilda-parent');
select pg_temp.accept_proposal('swap-tilda');
select is(pg_temp.workspace() #>> '{family,0,id}', pg_temp.saved('week-1')::text,
  'AK-005 the accepting family gets the first week');
select pg_temp.login('elsa-parent');
select is(pg_temp.workspace() #>> '{family,0,id}', pg_temp.saved('week-2')::text,
  'AK-005 the proposing family gets the second week despite the warning');
select pg_temp.login('mira-parent');
select throws_ok($$select pg_temp.accept_proposal('swap-mira')$$, '40001', null,
  'AK-016 a second acceptance cannot reuse an assignment that has already been exchanged');
reset role;
select is((select count(*) from private.rotation_swaps where offered_id = pg_temp.saved('elsa') and accepted_at is not null),
  1::bigint, 'AK-016 only one of the competing proposals is accepted');
select is((select count(*) from public.notification_outbox where type = 'rotation_update'
           and payload->>'reason' = 'proposed' and status = 'cancelled'),
  2::bigint, 'Pending notifications for both closed proposals are retired');
select is((select count(*) from public.invitations i join public.activities a on i.activity_id = a.id
           where a.team_id = pg_temp.fixture('host') and i.response = 'pending'
             and i.responded_at is null and i.response_comment is null
             and ((i.person_id = pg_temp.fixture('elsa') and i.activity_id in
                     (pg_temp.fixture('session-2-1'), pg_temp.fixture('session-2-3')))
               or (i.person_id = pg_temp.fixture('tilda') and i.activity_id in
                     (pg_temp.fixture('session-1-1'), pg_temp.fixture('session-1-3'))))),
  4::bigint, 'AK-005 both training sessions move with each child and all four answers are reset');
select is((select count(*) from public.notification_outbox where type = 'rotation_update'
           and payload->>'reason' = 'withdrawn' and user_id in (pg_temp.fixture('elsa-parent'), pg_temp.fixture('tilda-parent'))),
  2::bigint, 'AK-003 the two families are informed of changes to their schedules');

-- Withdraw from the third week. Assigning a replacement must require a
-- separate decision, even after an explicit change to the period roster.
set local role authenticated;
select pg_temp.login('mira-parent');
select public.command_rotation(pg_temp.fixture('home'),
  jsonb_build_object('op', 'withdraw', 'assignmentId', pg_temp.saved('mira')));
select pg_temp.login('home-leader');
select is(pg_temp.workspace() #> '{periods,0,weeks,2,assignments}', '[]'::jsonb,
  'AK-009 no replacement is appointed automatically');
select pg_temp.plan_change('member', 8, jsonb_build_object('personId', pg_temp.fixture('mira'), 'active', false));
select is(jsonb_array_length(pg_temp.workspace() #> '{periods,0,members}'), 2,
  'AK-001 explicit removal succeeds after the future place is released');
select pg_temp.plan_change('member', 9, jsonb_build_object('personId', pg_temp.fixture('sara'), 'active', true));
select pg_temp.assign(3, 10, 'sara');
select is(pg_temp.workspace() #>> '{periods,0,weeks,2,assignments,0,person,name}', 'Sara',
  'AK-001 and AK-009 a manager can explicitly add and select another participant');

-- A past week in the same period uses the host team's normal attendance
-- records. The players are guests and never join the host roster.
reset role;
set local request.jwt.claims = '{}';
insert into public.activities(id, organization_id, team_id, activity_type_id, title, starts_at, ends_at, status)
select pg_temp.fixture('past-' || d), pg_temp.fixture('club'), pg_temp.fixture('host'),
       pg_temp.fixture('training'), 'Tidigare träning ' || d,
       pg_temp.monday(-2) + d + time '18:00', pg_temp.monday(-2) + d + time '19:00', 'published'
from unnest(array[1, 3]) d;
insert into public.invitations(organization_id, activity_id, person_id, response, responded_at)
select pg_temp.fixture('club'), pg_temp.fixture('past-' || d), pg_temp.fixture('elsa'),
       case when d = 1 then 'declined' else 'accepted' end, pg_temp.monday(-2)
from unnest(array[1, 3]) d;
insert into private.rotation_weeks(id, organization_id, home_team_id, host_team_id, period_id,
                                   week_start, first_id, second_id, capacity)
values (pg_temp.fixture('past'), pg_temp.fixture('club'), pg_temp.fixture('home'), pg_temp.fixture('host'),
        pg_temp.saved('period'), pg_temp.monday(-2), pg_temp.fixture('past-3'), pg_temp.fixture('past-1'), 1);
insert into private.rotation_assignments(id, week_id, person_id)
values (pg_temp.fixture('past-elsa'), pg_temp.fixture('past'), pg_temp.fixture('elsa'));
insert into keys values ('past-elsa', pg_temp.fixture('past-elsa'));
insert into keys select 'after-swap-tilda', id from private.rotation_assignments
where person_id = pg_temp.fixture('tilda') and week_id = pg_temp.saved('week-1') and withdrawn_at is null;

create function pg_temp.followup() returns jsonb language sql as $$
  select pg_temp.workspace() #> '{periods,0,weeks,0,assignments,0}'
$$;
create function pg_temp.mark_again() returns void language sql as $$
  select public.command_rotation(pg_temp.fixture('home'), jsonb_build_object(
    'op', 'flag', 'assignmentId', pg_temp.saved('past-elsa'), 'offerAgain', true))
$$;
set local role authenticated;
select pg_temp.login('elsa-parent');
select throws_ok($$select pg_temp.propose('past-elsa', 'after-swap-tilda')$$, '55000', null,
  'AK-006 an already started week cannot be exchanged');
select pg_temp.login('home-leader');
select is(pg_temp.followup()->'outcomes',
  '[{"response":"declined","attendance":"unknown"},{"response":"accepted","attendance":"unknown"}]'::jsonb,
  'AK-011 neither a yes nor a no substitutes for an attendance record');
select throws_ok($$select pg_temp.mark_again()$$, '23514', null,
  'AK-012 a missing attendance report is not a confirmed absence');
select throws_ok($$select public.replace_activity_attendance(pg_temp.fixture('host'),
  pg_temp.fixture('past-1'), array[pg_temp.fixture('elsa')])$$, '42501', null,
  'AK-014 the home manager cannot write host attendance');
select pg_temp.login('host-leader');
select public.replace_activity_attendance(pg_temp.fixture('host'), pg_temp.fixture('past-1'), array[pg_temp.fixture('elsa')]);
select public.replace_activity_attendance(pg_temp.fixture('host'), pg_temp.fixture('past-3'), array[]::uuid[]);
select pg_temp.login('home-leader');
select is(pg_temp.followup()->'outcomes',
  '[{"response":"declined","attendance":"present"},{"response":"accepted","attendance":"absent"}]'::jsonb,
  'AK-010 the home leader sees the two independent host reports for the invited guest');
select pg_temp.mark_again();
select ok(pg_temp.followup() @> '{"offerAgain":true,"missed":true}'::jsonb,
  'AK-012 after one missed training the manager can request a new offer');

select public.command_rotation(pg_temp.fixture('home'), jsonb_build_object(
  'op', 'create', 'groupId', pg_temp.fixture('group'), 'name', 'Period 2',
  'weekIds', jsonb_build_array(pg_temp.saved('week-4'))));
select ok(pg_temp.workspace() #> '{periods,0,weeks,0,assignments}' = '[]'::jsonb
  and pg_temp.workspace() #>> '{periods,1,weeks,0,assignments,0,offerAgain}' = 'true',
  'AK-012 the previous flag is visible but the next period starts empty');
reset role;
insert into private.rotation_assignments(id, week_id, person_id)
values (pg_temp.fixture('other'), pg_temp.saved('week-4'), pg_temp.fixture('mira'));
insert into keys values ('other', pg_temp.fixture('other'));
update private.rotation_periods set published_at = now()
where id = (select period_id from private.rotation_weeks where id = pg_temp.saved('week-4'));
set local role authenticated;
select pg_temp.login('tilda-parent');
select throws_ok($$select pg_temp.propose('after-swap-tilda', 'other')$$, '23514', null,
  'AK-006 a family cannot request a week in another period');

-- The guest may disappear from the live roster after a withdrawal, but a
-- recorded mark belongs to the attendance report, not to the invitation.
reset role;
select pg_temp.login('host-leader');
delete from public.invitations where person_id = pg_temp.fixture('elsa') and activity_id = pg_temp.fixture('past-1');
set local role authenticated;
select pg_temp.login('home-leader');
select ok(pg_temp.workspace() @> '{"periods":[{"weeks":[{"assignments":[{"outcomes":[
  {"response":null,"attendance":"present"}]}]}]}]}'::jsonb,
  'AK-010 a revoked invitation does not erase the existing attendance record');

reset role;
select pg_temp.login('host-leader');
update public.activities set location = 'Plan B' where id = pg_temp.fixture('session-4-1');
select is((select count(*) from public.notification_outbox where type = 'rotation_update'
  and payload->>'reason' = 'changed' and user_id = pg_temp.fixture('mira-parent')), 1::bigint,
  'AK-003 the affected family is notified about the new location');
select throws_ok($$update public.activities set starts_at = starts_at + interval '7 days',
  ends_at = ends_at + interval '7 days' where id = pg_temp.fixture('session-4-1')$$, '55000', null,
  'A training cannot silently move out of an assigned week');
update public.activities set status = 'cancelled', cancelled_at = now() where id = pg_temp.fixture('session-4-1');
set local role authenticated;
select pg_temp.login('mira-parent');
select ok(pg_temp.workspace() @> '{"family":[{"sessions":[{"cancelled":true,"location":"Plan B"}]}]}'::jsonb,
  'A cancelled session stays in the assigned week');
reset role;
select pg_temp.login('host-leader');
delete from public.activities where id = pg_temp.fixture('session-4-3');
select ok(exists(select from public.notification_outbox where type = 'rotation_update'
  and payload->>'eventKey' = 'withdrawn:' || pg_temp.fixture('other')::text
  and user_id = pg_temp.fixture('mira-parent')),
  'Deleting an unsent session informs the family before the week disappears');

select * from finish();
rollback;
