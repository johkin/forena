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
values (pg_temp.fixture('training'), pg_temp.fixture('club'), 'Träning', 'traning', 'session'),
       (pg_temp.fixture('work'), pg_temp.fixture('club'), 'Arbetspass', 'arbetspass', 'work');
insert into public.teams(id, organization_id, section_id, slug, name, season)
values(pg_temp.fixture('other'),pg_temp.fixture('club'),pg_temp.fixture('section'),'other','F2017','2026');
insert into public.team_access_assignments(organization_id, team_id, person_id, access_profile_id)
select p.organization_id, pg_temp.fixture('other'), p.id, profile.id
from public.people p join public.team_access_profiles profile on profile.organization_id=p.organization_id
where p.user_id=pg_temp.fixture('mira-parent') and profile.key='team_admin';
insert into public.memberships(organization_id, person_id, team_id, role)
values(pg_temp.fixture('club'),pg_temp.fixture('sara'),pg_temp.fixture('other'),'participant');

insert into public.activities(id,organization_id,team_id,activity_type_id,title,starts_at,ends_at,location,
  status,invitation_audience_kind,invitation_send_at,response_due_at)
select pg_temp.fixture('event-'||n),pg_temp.fixture('club'),pg_temp.fixture('host'),
  pg_temp.fixture(case when n=4 then 'work' else 'training' end),'Aktivitet '||n,now()+interval '10 days'+n*interval '1 hour',
  now()+interval '10 days'+n*interval '2 hours','Plan A','published',
  case when n in (2,3) then 'players' end,
  case when n in (2,3) then now()+interval '1 day' end,now()+interval '2 days'
from generate_series(1,4) n;

insert into public.activity_duty_types(id,organization_id,team_id,name)
values(pg_temp.fixture('type'),pg_temp.fixture('club'),pg_temp.fixture('host'),'Kiosk');
insert into public.activity_duties(id,organization_id,activity_id,duty_type_id,timing_kind)
values(pg_temp.fixture('duty'),pg_temp.fixture('club'),pg_temp.fixture('event-4'),pg_temp.fixture('type'),'none');
insert into public.activity_duty_slots(id,organization_id,activity_id,duty_id)
values(pg_temp.fixture('slot'),pg_temp.fixture('club'),pg_temp.fixture('event-4'),pg_temp.fixture('duty'));

create function pg_temp.offer_id(n int, team text default 'host') returns uuid language sql as $$
 select (item->>'id')::uuid from jsonb_array_elements(public.read_activity_places(pg_temp.fixture(team))->'offers') item
 where item#>>'{activity,id}'=pg_temp.fixture('event-'||n)::text
$$;
create function pg_temp.choose(n int,child text,due timestamptz default null,home text default 'home')
returns jsonb language sql as $$
 select public.command_activity_places(pg_temp.fixture(home),jsonb_build_object(
   'op','confirm','groupId',case when home='home' then pg_temp.fixture('group') end,
   'assignments',jsonb_build_array(jsonb_build_object('offerId',pg_temp.offer_id(n,home),
    'personIds',array[pg_temp.fixture(child)],'responseDueAt',due))))
$$;
create function pg_temp.withdraw(offer uuid, guests text[], team text default 'host')
returns jsonb language sql as $$
 select public.command_activity_places(pg_temp.fixture(team),jsonb_build_object(
   'op','withdraw','offerId',offer,'personIds',array(select pg_temp.fixture(child) from unnest(guests) child)))
$$;
set local role authenticated;
select pg_temp.login('host-leader');
select throws_ok($$select public.read_activity_places(pg_temp.fixture('home'))$$,'42501',null,'No reading the invited team roster');
select throws_ok($$select public.command_rotation(pg_temp.fixture('host'),'{}')$$,'42501',null,'No weekly write path');
select public.command_activity_places(pg_temp.fixture('host'),jsonb_build_object('op','offer',
 'activityIds',array[pg_temp.fixture('event-1'),pg_temp.fixture('event-2'),pg_temp.fixture('event-3')],
 'teams',jsonb_build_array(jsonb_build_object('teamId',pg_temp.fixture('home')),jsonb_build_object('teamId',pg_temp.fixture('other'))),
 'capacity',1));
select public.command_activity_places(pg_temp.fixture('host'),jsonb_build_object('op','offer',
 'activityIds',array[pg_temp.fixture('event-4')],'teams',jsonb_build_array(
  jsonb_build_object('teamId',pg_temp.fixture('home'),'capacity',1),
  jsonb_build_object('teamId',pg_temp.fixture('other'),'capacity',2))));

savepoint empty_offer;
select set_config('test.previous_offer', pg_temp.offer_id(1)::text, true);
select pg_temp.withdraw(pg_temp.offer_id(1),'{}');
select ok(public.read_activity_places(pg_temp.fixture('host'))->'activities' @>
  jsonb_build_array(jsonb_build_object('id',pg_temp.fixture('event-1'))),'Withdrawn activity can be offered again');
select public.command_activity_places(pg_temp.fixture('host'),jsonb_build_object('op','offer',
 'activityIds',array[pg_temp.fixture('event-1')],'capacity',1,
 'teams',jsonb_build_array(jsonb_build_object('teamId',pg_temp.fixture('home')))));
select isnt(pg_temp.offer_id(1),current_setting('test.previous_offer')::uuid,'Re-offering creates a new offer');
select throws_ok($$select pg_temp.withdraw(current_setting('test.previous_offer')::uuid,'{}')$$,
  'P0001',null,'Stale withdrawal cannot remove the new offer');
select pg_temp.login('home-leader');
select throws_ok($$select public.command_activity_places(pg_temp.fixture('home'),jsonb_build_object('op','confirm',
  'assignments',jsonb_build_array(jsonb_build_object('offerId',current_setting('test.previous_offer'),
    'personIds',array[pg_temp.fixture('elsa')]))))$$,'P0001',null,'Stale assignment cannot book the new offer');
reset role;
select is_empty($$select from public.notification_outbox where payload->>'reason'='offer_withdrawn'$$,
  'Empty withdrawal does not notify any family');
rollback to savepoint empty_offer;

select pg_temp.login('home-leader');
select is(jsonb_array_length(public.read_activity_places(pg_temp.fixture('home'))->'offers'),4,'Independent single and batch offers');
select throws_ok($$select pg_temp.choose(1,'sara')$$,'P0001',null,'Recheck group on confirmation');
select pg_temp.choose(1,'elsa');
select throws_ok($$select pg_temp.choose(1,'mira')$$,'P0001',null,'No overbooking');
select pg_temp.choose(2,'elsa');
select pg_temp.choose(3,'tilda');
select ok(exists(select from jsonb_array_elements(public.read_activity_places(pg_temp.fixture('home'))->'offers') item
  where item#>>'{activity,id}'=pg_temp.fixture('event-4')::text
    and item->'conflicts' @> jsonb_build_array(jsonb_build_object('personId',pg_temp.fixture('tilda')))),
  'A scheduled but unsent reservation warns about overlaps');
select pg_temp.choose(4,'mira');
select is(jsonb_array_length(public.activity_place_history(pg_temp.fixture('home'),pg_temp.fixture('group'),
  pg_temp.fixture('training'))->'players'),3,'Only subgroup history');
select ok(public.read_activity_places(pg_temp.fixture('home'))->'offers' @> '[{"teams":[{"booked":1}]}]'::jsonb,
 'Confirmed seats consumed immediately');
select pg_temp.login('mira-parent');
select throws_ok($$select pg_temp.choose(1,'sara',null,'other')$$,'P0001',null,'Pot shared between teams');
select pg_temp.choose(4,'sara',null,'other');
select is(jsonb_array_length(public.my_activity_places()),1,'Guardian sees own child only');
select pg_temp.login('elsa-parent');
select is(jsonb_array_length(public.my_activity_places()),2,'Guardian sees both scheduled and immediate');
select ok(public.my_activity_places() @> '[{"invited":false,"teamName":"F2015"}]'::jsonb,'Upcoming dispatch shown');
select is((select count(*) from public.invitations where person_id=pg_temp.fixture('elsa')),1::bigint,'One immediately answerable invitation');

savepoint scheduled_withdrawal;
select pg_temp.login('home-leader');
select throws_ok($$select pg_temp.withdraw(pg_temp.offer_id(2,'home'),'{elsa}','home')$$,
  'P0001',null,'Invited leader cannot withdraw the offer');
select throws_ok($$select pg_temp.withdraw(pg_temp.offer_id(2,'home'),'{elsa}')$$,
  '42501',null,'Invited leader cannot act as the host');
select pg_temp.login('host-leader');
select throws_ok($$select public.command_activity_places(pg_temp.fixture('host'),
  jsonb_build_object('op','withdraw','offerId',pg_temp.offer_id(2)))$$,
  'P0001',null,'Cannot withdraw without confirming the guest list');
select throws_ok($$select pg_temp.withdraw(pg_temp.offer_id(2),'{tilda}')$$,
  'P0001','Gästlistan har ändrats. Uppdatera platserna och granska listan igen.',
  'A changed guest needs a new review even at the same headcount');
select pg_temp.withdraw(pg_temp.offer_id(2),'{elsa}');
select pg_temp.login('home-leader');
select is(pg_temp.offer_id(2,'home'),null::uuid,'Removed from incoming offers');
select pg_temp.login('elsa-parent');
select is(jsonb_array_length(public.my_activity_places()),1,'Only the withdrawn reservation disappears');
reset role;
select set_config('request.jwt.claims','{}',true);
update public.activities set invitation_send_at=now()-interval '1 minute' where id=pg_temp.fixture('event-2');
select public.queue_due_activity_invitations();
select is_empty($$select from public.invitations where activity_id=pg_temp.fixture('event-2')$$,
  'Scheduled dispatch cannot resurrect a cancelled reservation');
select is((select array_agg(user_id) from public.notification_outbox where payload->>'reason'='offer_withdrawn'),
  array[pg_temp.fixture('elsa-parent')],'Scheduled reservation cancellation reaches only the affected family');
rollback to savepoint scheduled_withdrawal;

-- The ordinary scheduler can create an invitation first for a dual member.
savepoint dual_member;
reset role;
select set_config('request.jwt.claims','{}',true);
insert into public.memberships(organization_id,person_id,team_id,role)
values(pg_temp.fixture('club'),pg_temp.fixture('elsa'),pg_temp.fixture('host'),'participant');
update public.activities set invitation_send_at=now()-interval '1 minute' where id=pg_temp.fixture('event-2');
select public.queue_due_activity_invitations();
set local role authenticated;
select pg_temp.login('host-leader');
select pg_temp.withdraw(pg_temp.offer_id(2),'{elsa}');
reset role;
select ok(exists(select from public.invitations where activity_id=pg_temp.fixture('event-2')
  and person_id=pg_temp.fixture('elsa')),'A dual member keeps the invitation created by the host');
rollback to savepoint dual_member;

update public.invitations set response='declined',responded_at=now() where person_id=pg_temp.fixture('elsa');
select throws_ok($$update public.invitations set response='accepted' where person_id=pg_temp.fixture('elsa')$$,
 '23514',null,'Declining cannot reclaim a released place');
select pg_temp.login('mira-parent');
select pg_temp.choose(1,'sara',null,'other');
reset role;
select is((select count(*) from public.notification_outbox where payload->>'reason'='declined'),2::bigint,'Both teams notified');
select set_config('request.jwt.claims','{}',true);
update public.activities set invitation_send_at=now()-interval '2 hours',
  response_due_at=case when id=pg_temp.fixture('event-3') then now()-interval '1 hour' else response_due_at end
  where id in (pg_temp.fixture('event-2'),pg_temp.fixture('event-3'));
select public.queue_due_activity_invitations();
select is((select count(*) from public.invitations where activity_id=pg_temp.fixture('event-2')),1::bigint,'Scheduled guest sent once');
select is((select released from private.place_reservations where activity_id=pg_temp.fixture('event-3')),'unsent','Invalid delayed dispatch releases place');
select is((select count(*) from public.invitations where activity_id=pg_temp.fixture('event-3')),0::bigint,'Unsent has no invitation history');
update public.notification_outbox set status='sent',sent_at=now()
 where type='activity_invitation' and payload->>'activityId'=pg_temp.fixture('event-2')::text;
update public.activities set response_due_at=now()-interval '1 hour' where id=pg_temp.fixture('event-2');
select public.queue_due_activity_invitations();
select is((select released from private.place_reservations where activity_id=pg_temp.fixture('event-2')),'expired','Pending reservation expires');
select is((select response from public.invitations where activity_id=pg_temp.fixture('event-2')),'pending','Unanswered stays pending');
set local role authenticated;
select pg_temp.login('home-leader');
select throws_ok($$select pg_temp.choose(2,'mira')$$,'P0001',null,'Replacement needs deadline');
select throws_ok($$select pg_temp.choose(2,'mira',now()+interval '12 days')$$,'P0001',null,'No deadline after start');
savepoint at_start;
select lives_ok($$select pg_temp.choose(2,'mira',now()+interval '10 days 2 hours')$$,
  'Replacement deadline may equal activity start');
rollback to savepoint at_start;
select pg_temp.choose(2,'mira',now()+interval '1 hour');
reset role;
select is(private.invitation_deadline(pg_temp.fixture('event-2'),pg_temp.fixture('mira')),now()+interval '1 hour','Individual deadline');
select is((select response_due_at from public.activities where id=pg_temp.fixture('event-2')),now()-interval '1 hour','Host unchanged');

select set_config('request.jwt.claims','{}',true);
update public.notification_outbox set status='sent',sent_at=now()
 where type='activity_invitation' and payload->>'activityId'=pg_temp.fixture('event-2')::text;
update private.place_reservations set replacement_due_at=now()
 where activity_id=pg_temp.fixture('event-2') and person_id=pg_temp.fixture('mira');
select public.queue_due_activity_invitations();
select ok(exists(select from private.place_reservations r join public.invitations i using(activity_id,person_id)
 where r.activity_id=pg_temp.fixture('event-2') and r.person_id=pg_temp.fixture('mira')
   and r.released='expired' and i.response='pending'),'An unanswered replacement is released at its personal deadline');

savepoint released_places;
select pg_temp.login('host-leader');
update public.notification_outbox set status='processing' where payload->>'reason'='declined';
set local role authenticated;
select pg_temp.withdraw(pg_temp.offer_id(1),'{sara}');
select pg_temp.withdraw(pg_temp.offer_id(2),'{}');
select pg_temp.withdraw(pg_temp.offer_id(3),'{}');
reset role;
select is((select array_agg(released order by released) from private.place_reservations
  where activity_id<>pg_temp.fixture('event-4')),array['declined','expired','expired','unsent'],
  'Prior releases and response locks survive withdrawal');
select is_empty($$select from public.notification_outbox where payload->>'reason'='offer_withdrawn'$$,
  'No cancellation for a prior decline, expired invitation or a person without a recipient');
select is_empty($$select from public.notification_outbox where type='rotation_update' and status in ('pending','processing')$$,
  'Nobody gets a queued replacement prompt for a withdrawn offer');
rollback to savepoint released_places;

-- A guest's reservation and response must leave the kiosk available.
insert into public.people(id,organization_id,display_name)
values(pg_temp.fixture('host-child'),pg_temp.fixture('club'),'Alva');
insert into public.memberships(organization_id,person_id,team_id,role)
values(pg_temp.fixture('club'),pg_temp.fixture('host-child'),pg_temp.fixture('host'),'participant');

set local role authenticated;
select pg_temp.login('mira-parent');
update public.invitations set response='accepted',responded_at=now() where activity_id=pg_temp.fixture('event-4') and person_id=pg_temp.fixture('mira');
select is((select response::text from public.invitations where activity_id=pg_temp.fixture('event-4') and person_id=pg_temp.fixture('mira')),
  'accepted','Guest accepts invitation without an assigned shift');
select pg_temp.login('host-leader');
select is((select array_agg((candidate->>'personId')::uuid)
  from jsonb_array_elements(public.activity_duty_fairness(pg_temp.fixture('event-4'),current_date)) candidate),
  array[pg_temp.fixture('host-child')],'Only home players can be suggested for a shift');
select throws_ok($$select public.command_activity_duty(pg_temp.fixture('event-4'),jsonb_build_object(
  'op','assign_batch','assignments',jsonb_build_array(jsonb_build_object(
    'personId',pg_temp.fixture('mira'),'slotId',pg_temp.fixture('slot'),'revision',1))))$$,
  '23514',null,'Batch distribution rechecks guest status');
reset role;
select ok((select person_id is null from public.activity_duty_slots where id=pg_temp.fixture('slot')),
  'A guest place on a work activity does not consume the kiosk slot');
select ok(private.duty_person_eligible(pg_temp.fixture('event-4'),pg_temp.fixture('mira')),
  'Guest can still volunteer separately');

-- A guest received the immediate invitation before the host scheduled
-- invitations for a sibling. The later batch must include only the sibling.
select set_config('request.jwt.claims','{}',true);
insert into public.person_guardians(organization_id,person_id,guardian_user_id)
values(pg_temp.fixture('club'),pg_temp.fixture('host-child'),pg_temp.fixture('mira-parent'));
update public.activities set invitation_send_at=now()-interval '1 minute',invitation_audience_kind='players'
 where id=pg_temp.fixture('event-4');
select public.queue_due_activity_invitations();
select ok(exists(select from public.notification_outbox where user_id=pg_temp.fixture('mira-parent')
  and payload->>'activityId'=pg_temp.fixture('event-4')::text
  and payload->'personIds'=jsonb_build_array(pg_temp.fixture('host-child'))),
  'Earlier guest delivery does not suppress the scheduled sibling invitation');

savepoint quota_withdrawal;
-- Mira can receive notices personally. Her guardian represents both guests.
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values(pg_temp.fixture('mira-account'),'mira@rotation.test',now(),'{"display_name":"Mira"}');
update public.people set user_id=pg_temp.fixture('mira-account') where id=pg_temp.fixture('mira');
insert into public.organization_members(organization_id,user_id,role)
values(pg_temp.fixture('club'),pg_temp.fixture('mira-account'),'member');
insert into public.person_guardians(organization_id,person_id,guardian_user_id)
values(pg_temp.fixture('club'),pg_temp.fixture('sara'),pg_temp.fixture('mira-parent'));

-- One reminder may contain both the guest and an ordinary participant.
insert into public.notification_outbox(organization_id,user_id,type,payload)
values(pg_temp.fixture('club'),pg_temp.fixture('mira-parent'),'invitation_reminder',
  jsonb_build_object('activityId',pg_temp.fixture('event-4'),
    'personIds',array[pg_temp.fixture('mira'),pg_temp.fixture('host-child')]));
update public.notification_outbox set status='processing',attempts=5
  where type='invitation_reminder' and payload->>'activityId'=pg_temp.fixture('event-4')::text;
set local role authenticated;
select pg_temp.login('host-leader');
select throws_ok($$select pg_temp.withdraw(pg_temp.offer_id(4),'{sara}')$$,'P0001',null,
  'Host must review the accepted guest too');
select pg_temp.withdraw(pg_temp.offer_id(4),'{sara,mira}');
reset role;
select is((select array_agg(person_id) from public.invitations where activity_id=pg_temp.fixture('event-4')),
  array[pg_temp.fixture('host-child')],'Cancels accepted and pending guests across quotas, keeps host invitation');
select is((select count(*) from public.notification_outbox where status='pending' and attempts<5
  and payload->>'activityId'=pg_temp.fixture('event-4')::text
  and payload->'personIds'=jsonb_build_array(pg_temp.fixture('host-child'))),2::bigint,
  'Sibling invitation and pruned reminder are both still queued');
select is_empty($$select from public.notification_outbox where status='pending'
  and payload->>'activityId'=pg_temp.fixture('event-4')::text and payload->'personIds' ? pg_temp.fixture('mira')::text$$,
  'No queued invitations or reminders for the cancelled guest');
select results_eq($$select user_id from public.notification_outbox where status='pending'
  and payload->>'reason'='offer_withdrawn' and message->>'text' like '%Aktivitet 4%' order by user_id$$,
  $$select pg_temp.fixture(account) from unnest(array['mira-account','mira-parent']) account order by 1$$,
  'Player and shared guardian each get the cancellation with activity details once');
select ok(exists(select from public.audit_log where action='activity_places.withdraw'
  and actor_user_id=pg_temp.fixture('host-leader') and details->>'cancelled'='2'),'Withdrawal audited with guest count');
rollback to savepoint quota_withdrawal;

update public.activities set response_due_at=now() where id=pg_temp.fixture('event-4');
select public.queue_due_activity_invitations();
select is((select count(*) from private.live_places where activity_id=pg_temp.fixture('event-4')),1::bigint,
  'An on-time acceptance is retained after deadline');
set local role authenticated;
select pg_temp.login('mira-parent');
update public.invitations set response='declined',responded_at=now()
 where activity_id=pg_temp.fixture('event-4') and person_id=pg_temp.fixture('mira');
reset role;
select is((select count(*) from private.live_places where activity_id=pg_temp.fixture('event-4')),0::bigint,
  'An accepted guest can still withdraw after deadline');
select is((select count(*) from public.notification_outbox where payload->>'reason'='declined'),3::bigint,
  'Only the affected team is notified of a returned quota place');

-- Two other teams, own training, another type and an older invitation.
select set_config('request.jwt.claims','{}',true);
insert into public.activities(id,organization_id,team_id,activity_type_id,title,starts_at,ends_at,status)
select pg_temp.fixture('past-'||n),pg_temp.fixture('club'),pg_temp.fixture(team),
  pg_temp.fixture(kind),'Tidigare aktivitet',now()-age,now()-age+interval '1 hour','published'
from (values (1,'host','training',interval '2 days'),(2,'other','training',interval '3 days'),
  (3,'home','training',interval '4 days'),(4,'host','work',interval '5 days'),
  (5,'other','training',interval '5 months'),(6,'host','training',interval '7 months')) x(n,team,kind,age);
insert into public.invitations(organization_id,activity_id,person_id,response,responded_at,activity_role)
select pg_temp.fixture('club'),pg_temp.fixture('past-'||n),pg_temp.fixture('elsa'),
  case when n=5 then 'declined' else 'accepted' end, now()-interval '1 year','participant'
from generate_series(1,6) n;
insert into public.activity_attendance_reports(id,organization_id,activity_id,reported_by)
select pg_temp.fixture('report-'||n),pg_temp.fixture('club'),pg_temp.fixture('past-'||n),pg_temp.fixture('host-leader')
from unnest(array[1,3,4,5,6]) n;
insert into public.activity_attendance_records(organization_id,report_id,person_id)
select pg_temp.fixture('club'),pg_temp.fixture('report-'||n),pg_temp.fixture('elsa')
from unnest(array[1,3,4,6]) n;
create function pg_temp.elsa_history() returns jsonb language sql as $$
 select value from jsonb_array_elements(public.activity_place_history(
  pg_temp.fixture('home'),pg_temp.fixture('group'),pg_temp.fixture('training'))->'players')
 where value->>'personId'=pg_temp.fixture('elsa')::text
$$;
set local role authenticated;
select pg_temp.login('home-leader');
select ok(pg_temp.elsa_history() @> '{"offers":3,"declines":1,"attended":1,"unknown":1,"trained":1}'::jsonb,
 'Same type across other teams, six months, actual attendance independent of response and own sessions');
select public.command_activity_places(pg_temp.fixture('home'),jsonb_build_object('op','policy','policy',
 jsonb_build_object('typeId',pg_temp.fixture('training'),'months',3,'mode','attendance','text','')));
select ok(pg_temp.elsa_history() @> '{"offers":2,"declines":0,"attended":1,"unknown":1}'::jsonb,
 'Type policy changes history window');
select pg_temp.login('host-leader');
select throws_ok($$select pg_temp.elsa_history()$$,'42501',null,'Host cannot read other team history');
reset role;

select * from finish();
rollback;
