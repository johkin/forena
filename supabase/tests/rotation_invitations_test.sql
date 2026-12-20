begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
set local time zone 'Europe/Stockholm';
create function pg_temp.key(n integer) returns uuid language sql immutable as $$
  select md5('rotation-invitations-' || n)::uuid
$$;
create function pg_temp.monday(n integer) returns date language sql stable as $$
  select date_trunc('week', now())::date + (n+1)*7
$$;

insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.key(n), n||'@invite.test', jsonb_build_object('display_name','Guardian '||n)
from generate_series(1,2) n;
insert into public.organizations(id,slug,name,time_zone)
values(pg_temp.key(3),'invitation-test','Testklubben','Europe/Stockholm');
insert into public.organization_members(organization_id,user_id,role)
select pg_temp.key(3),pg_temp.key(n),'member' from generate_series(1,2) n;
insert into messaging.telegram_connections(user_id,telegram_id,consent_at)
values(pg_temp.key(1),'444',now()),(pg_temp.key(2),'555',now());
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
insert into public.person_guardians(organization_id,person_id,guardian_user_id)
select pg_temp.key(3),pg_temp.key(n),pg_temp.key(case when n=11 then 2 else 1 end)
from generate_series(10,13) n;

-- 20/21 are enabled, 22/23 disabled and 24/25 unpublished. Child 13
-- belongs to the host. Child 10 shares a guardian with that child.
insert into public.activities(id,organization_id,team_id,activity_type_id,title,starts_at,
  ends_at,status,invitation_send_at,invitation_audience_kind)
select pg_temp.key(20+n),pg_temp.key(3),pg_temp.key(6),
  case when n%2=0 then pg_temp.key(7) else
    (select id from public.activity_types where slug='traning' and organization_id is null)
  end,'Training '||n,
  pg_temp.monday(n/2)+(n%2)+time '17:00', pg_temp.monday(n/2)+(n%2)+time '19:00',
  'published',now()-interval '10 minutes','players'
from generate_series(0,5) n;

insert into private.rotation_periods(id,organization_id,home_team_id,host_team_id,name,published_at)
select pg_temp.key(n),pg_temp.key(3),pg_temp.key(5),pg_temp.key(6),'Period '||n,
  case when n=30 then now() end
from generate_series(30,31) n;
insert into private.rotation_members(period_id,person_id)
select pg_temp.key(period),pg_temp.key(child)
from generate_series(30,31) period cross join generate_series(10,12) child;
insert into private.rotation_weeks(id,organization_id,home_team_id,host_team_id,
  week_start,first_id,second_id,capacity,enabled,period_id)
select pg_temp.key(40+n),pg_temp.key(3),pg_temp.key(5),pg_temp.key(6),pg_temp.monday(n),
  pg_temp.key(20+2*n),pg_temp.key(21+2*n),1,n<>1,pg_temp.key(30+n/2)
from generate_series(0,2) n;
insert into private.rotation_assignments(id,week_id,person_id)
select pg_temp.key(50+n),pg_temp.key(40+n),pg_temp.key(10+n) from generate_series(0,2) n;

select ok(not has_function_privilege('authenticated','public.materialize_due_activity_invitations(integer)','execute')
  and not has_function_privilege('authenticated','private.sync_rotation_invitations(uuid)','execute')
  and not has_table_privilege('authenticated','private.rotation_invitations','select'),
  'Families and team managers cannot run the scheduler or inspect private links');
select is((select count(*) from public.invitations where organization_id=pg_temp.key(3)),0::bigint,
  'Publication alone never sends an invitation');
select public.queue_due_activity_invitations();
select is((select count(*) from public.invitations where person_id=pg_temp.key(13)),6::bigint,
  'Host invitations are preserved independently of rotation');
select is((select count(*) from public.invitations where person_id=pg_temp.key(10)
  and activity_id in (pg_temp.key(20),pg_temp.key(21)) and response='pending'),2::bigint,
  'AK-004 only this week’s assigned player receives both invitations');
select is((select count(*) from public.invitations where person_id in (pg_temp.key(11),pg_temp.key(12))),
  0::bigint,'AK-004 disabled week and draft period are excluded');
select is((select count(*) from public.notification_outbox where user_id=pg_temp.key(1)
  and type='activity_invitation' and payload->'personIds' @> jsonb_build_array(pg_temp.key(10),pg_temp.key(13))),
  2::bigint,'Both children remain in their shared guardian’s message');
select is((select count(*) from messaging.telegram_invitations where user_id=pg_temp.key(1)
  and message->>'person'='Child 10'),2::bigint,
  'Both shared and club-specific training types generate Telegram replies');
select public.queue_due_activity_invitations();
select is((select count(*) from public.notification_outbox where user_id=pg_temp.key(1)
  and type='activity_invitation'),6::bigint,'Second worker pass does not duplicate invitations');

-- Inject a conflicting independent invitation after preflight. The ordinary
-- scheduler would keep it. A swap must roll back both weeks even if the
-- incoming invitation happens to be pending.
create function pg_temp.conflicting_swap() returns void language plpgsql as $$
begin
  perform private.check_rotation_swap(pg_temp.key(50),pg_temp.key(51));
  insert into public.invitations(organization_id,activity_id,person_id)
    values(pg_temp.key(3),pg_temp.key(20),pg_temp.key(11));
  update private.rotation_assignments set withdrawn_at=now() where id in (pg_temp.key(50),pg_temp.key(51));
  insert into private.rotation_assignments(week_id,person_id)
    values(pg_temp.key(40),pg_temp.key(11)),(pg_temp.key(41),pg_temp.key(10));
  perform private.sync_rotation_invitations(pg_temp.key(30));
  perform private.verify_rotation_swap(pg_temp.key(50),pg_temp.key(51));
end $$;
select throws_ok($$select pg_temp.conflicting_swap()$$,'23514',
  'Kallelserna har ändrats. Inget byte genomfördes.','AK-007 a missing ownership link aborts a swap');
select is((select count(*) from public.invitations where person_id=pg_temp.key(10)),2::bigint,
  'Both original invitations survive a failed synchronization');

update private.rotation_weeks set enabled=true where id=pg_temp.key(41);
update private.rotation_assignments set withdrawn_at=now() where id=pg_temp.key(50);
insert into private.rotation_assignments(id,week_id,person_id)
values(pg_temp.key(55),pg_temp.key(40),pg_temp.key(11));
select private.sync_rotation_invitations(pg_temp.key(30));
select is((select count(*) from public.invitations where person_id=pg_temp.key(10)),0::bigint,
  'Withdrawal retires both rotation invitations');
select is((select count(*) from messaging.telegram_invitations where user_id=pg_temp.key(1)
  and message->>'person'='Child 10'),0::bigint,'Old Telegram replies are invalidated');
select is((select count(*) from public.notification_outbox where user_id=pg_temp.key(1)
  and type='activity_invitation' and status='pending' and payload->'personIds'=jsonb_build_array(pg_temp.key(13))),
  6::bigint,'Pending deliveries still include the sibling');
select is((select count(*) from public.notification_outbox where user_id=pg_temp.key(2)
  and type='activity_invitation' and status='pending' and payload->'personIds'=jsonb_build_array(pg_temp.key(11))),
  2::bigint,'Only the replacement receives new messages, no retroactive inclusion for a disabled dispatch');
select is((select count(*) from messaging.telegram_invitations where user_id=pg_temp.key(2)
  and message->>'person'='Child 11'),2::bigint,'Replacement gets new Telegram replies');
delete from public.invitations where activity_id=pg_temp.key(20) and person_id=pg_temp.key(11);
select private.sync_rotation_invitations(pg_temp.key(30));
select is((select count(*) from public.invitations where person_id=pg_temp.key(11)),1::bigint,
  'A revoked invitation stays revoked during later synchronization');

-- A separate host invitation can coexist with a later assignment. The family
-- response belongs to that invitation and cannot be overwritten by the team.
insert into public.invitations(organization_id,activity_id,person_id,response,responded_at)
values(pg_temp.key(3),pg_temp.key(20),pg_temp.key(10),'accepted',now());
update private.rotation_assignments set withdrawn_at=now() where id=pg_temp.key(55);
insert into private.rotation_assignments(id,week_id,person_id)
values(pg_temp.key(56),pg_temp.key(40),pg_temp.key(10));
select private.sync_rotation_invitations(pg_temp.key(30));
update private.rotation_assignments set withdrawn_at=now() where id=pg_temp.key(56);
select private.sync_rotation_invitations(pg_temp.key(30));
select is((select response from public.invitations where person_id=pg_temp.key(10)), 'accepted',
  'Changing the rotation never deletes or resets an independently invited player’s reply');
select * from finish();
rollback;
