-- Only a scheduled dispatch can open a session to subsequent replacements.
-- Keep the scope of that decision even if a week had vacant seats at send time.
create table private.rotation_dispatches (
  week_id uuid not null references private.rotation_weeks(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,
  primary key (activity_id, week_id)
);

-- Remember ownership separately. Ordinary invitations must never be reassigned.
-- A NULL invitation_id means the host revoked or independently invited the
-- player. Never recreate the invitation when synchronizing a different seat.
create table private.rotation_invitations (
  assignment_id uuid not null references private.rotation_assignments(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,
  invitation_id uuid unique references public.invitations(id) on delete set null,
  primary key (assignment_id, activity_id)
);
alter table private.rotation_dispatches enable row level security;
alter table private.rotation_invitations enable row level security;
revoke all on private.rotation_dispatches, private.rotation_invitations from public, anon, authenticated;

-- Recheck session identity, host, local week and audience after activity edits.
create view private.rotation_sessions with (security_invoker = true) as
select w.id as week_id, w.period_id, w.enabled, a.id as activity_id, a.organization_id
from private.rotation_weeks w
join private.rotation_periods p on p.id=w.period_id and p.organization_id=w.organization_id
  and p.host_team_id=w.host_team_id and p.home_team_id=w.home_team_id
join public.organizations o on o.id=w.organization_id
join public.activities a on a.id in (w.first_id,w.second_id)
  and a.team_id=w.host_team_id and a.organization_id=w.organization_id
join public.activity_types t on t.id=a.activity_type_id
  and (t.organization_id is null or t.organization_id=w.organization_id)
where p.published_at is not null and a.status='published' and t.system_category='session'
  and date_trunc('week', a.starts_at at time zone o.time_zone)::date=w.week_start
  and a.invitation_audience_kind is distinct from 'leaders'
  and not coalesce(a.invitation_audience_kind='selection'
    and a.invitation_audience_roles=array['leader']::text[]
    and cardinality(a.invitation_audience_group_ids)=0
    and cardinality(a.invitation_audience_responsibility_type_ids)=0, false);
revoke all on private.rotation_sessions from public, anon, authenticated;

-- Called with the activity locked. New invitation IDs invalidate stale replies,
-- including old Telegram/WhatsApp buttons. No response or comment is copied.
create function private.add_rotation_invitees(target_activity_id uuid, target_period_id uuid)
returns uuid[] language sql set search_path='' as $$
  with candidates as (
    select distinct on (r.person_id) r.id, r.person_id, s.organization_id
    from private.rotation_sessions s
    join private.rotation_dispatches d using (week_id,activity_id)
    join private.rotation_assignments r on r.week_id=s.week_id and r.withdrawn_at is null
    where s.activity_id=target_activity_id and s.enabled
      and (target_period_id is null or s.period_id=target_period_id)
      and not exists (select from private.rotation_invitations ri
        where ri.assignment_id=r.id and ri.activity_id=s.activity_id)
    order by r.person_id,r.id
  ), created as (
    insert into public.invitations(organization_id,activity_id,person_id,activity_role)
    select organization_id,target_activity_id,person_id,'participant' from candidates
    on conflict (activity_id,person_id) do nothing
    returning id,person_id
  ), linked as (
    insert into private.rotation_invitations(assignment_id,activity_id,invitation_id)
    select c.id,target_activity_id,i.id from candidates c left join created i using (person_id)
    returning assignment_id,invitation_id
  )
  select array(select c.person_id from candidates c join linked l on l.assignment_id=c.id
    where l.invitation_id is not null);
$$;
revoke all on function private.add_rotation_invitees(uuid,uuid) from public,anon,authenticated;

-- Reuse the scheduler's exact locked batch and its normal recipient, guardian,
-- outbox and reminder paths. No extra pass over historic/future activities.
alter function public.materialize_due_activity_invitations(integer) set schema private;
revoke all on function private.materialize_due_activity_invitations(integer) from public,anon,authenticated,service_role;

create function public.materialize_due_activity_invitations(batch_size integer default 100)
returns integer language plpgsql security definer set search_path='' as $$
declare
  total integer;
  session_id uuid;
begin
  total := private.materialize_due_activity_invitations(batch_size);
  for session_id in
    with opened as (
      insert into private.rotation_dispatches(week_id,activity_id)
      select s.week_id,s.activity_id
      from pg_temp.due_invitation_activities_v3 due
      join private.rotation_sessions s on s.activity_id=due.id
      join public.activities a on a.id=due.id
      where s.enabled and a.starts_at>now()
      on conflict do nothing
      returning activity_id
    )
    select distinct activity_id from opened
  loop
    total := total + cardinality(private.add_rotation_invitees(session_id,null));
  end loop;
  return total;
end $$;
revoke all on function public.materialize_due_activity_invitations(integer) from public,anon,authenticated;
grant execute on function public.materialize_due_activity_invitations(integer) to service_role;

-- The caller has locked and authorized the period and both assignments. Lock
-- sessions in a stable order before checking all four sides of a week swap.
create function private.check_rotation_swap(offered_id uuid, requested_id uuid)
returns void language plpgsql set search_path='' as $$
declare
  item record;
  previous_id uuid;
  incoming_id uuid;
  owned_id uuid;
  checked integer := 0;
begin
  for item in
    select a.*, w.id as week_id, r.id as assignment_id, r.person_id as outgoing,
      other.person_id as incoming
    from private.rotation_assignments r
    join private.rotation_weeks w on w.id=r.week_id
    join private.rotation_assignments other
      on other.id=case when r.id=offered_id then requested_id else offered_id end
    join public.activities a on a.id in (w.first_id,w.second_id)
    where r.id in (offered_id,requested_id) and r.withdrawn_at is null and other.withdrawn_at is null
    order by a.id for update of a
  loop
    checked := checked+1;
    select i.id into previous_id from public.invitations i
      where i.activity_id=item.id and i.person_id=item.outgoing for update;
    select i.id into incoming_id from public.invitations i
      where i.activity_id=item.id and i.person_id=item.incoming for update;
    select ri.invitation_id into owned_id from private.rotation_invitations ri
      where ri.activity_id=item.id and ri.assignment_id=item.assignment_id;

    if item.starts_at<=clock_timestamp()
      or not exists(select from private.rotation_sessions s
        where s.activity_id=item.id and s.week_id=item.week_id)
      or incoming_id is not null or previous_id is distinct from owned_id
      or (exists(select from private.rotation_dispatches d
            where d.week_id=item.week_id and d.activity_id=item.id)
          and (owned_id is null or item.invitation_materialized_at is null
            or item.invitation_send_at>now() or item.response_due_at<=clock_timestamp()
            or not exists(select from private.rotation_weeks w where w.id=item.week_id and w.enabled)))
    then
      raise exception 'Kallelserna kan inte uppdateras. Inget byte genomfördes.' using errcode='23514';
    end if;
  end loop;
  if checked<>4 then
    raise exception 'Kontrollera veckornas träningar före byte.' using errcode='23514';
  end if;
end $$;
revoke all on function private.check_rotation_swap(uuid,uuid) from public,anon,authenticated;

-- Called after changing a published period, inside the same transaction. Lock
-- even unsent sessions so the scheduler sees either the old or the new roster.
create function private.sync_rotation_invitations(target_period_id uuid)
returns void language plpgsql set search_path='' as $$
declare
  a public.activities;
  removed uuid;
  added uuid[];
begin
  for a in
    select activity.* from private.rotation_weeks w
    join public.activities activity on activity.id in (w.first_id,w.second_id)
      and activity.organization_id=w.organization_id and activity.team_id=w.host_team_id
    where w.period_id=target_period_id and activity.starts_at>now() and activity.status='published'
    order by activity.id for update of activity
  loop
    for removed in
      delete from public.invitations i using private.rotation_invitations ri,
        private.rotation_assignments r, private.rotation_weeks w
      where i.id=ri.invitation_id and i.activity_id=a.id and ri.activity_id=a.id
        and r.id=ri.assignment_id and r.withdrawn_at is not null and i.person_id=r.person_id
        and w.id=r.week_id and w.period_id=target_period_id
      returning i.person_id
    loop
      -- A guardian may have another invited child in the same queued message.
      update public.notification_outbox n
      set payload=jsonb_set(n.payload,'{personIds}',(n.payload->'personIds')-removed::text),
          status=case when jsonb_array_length(n.payload->'personIds')=1 then 'cancelled' else n.status end
      where n.organization_id=a.organization_id and n.type in ('activity_invitation','invitation_reminder')
        and n.status in ('pending','failed') and n.payload->>'activityId'=a.id::text
        and n.payload->'personIds' @> jsonb_build_array(removed);
    end loop;

    -- Use the transaction timestamp after swap preflight, so crossing a
    -- deadline mid-write cannot commit only one side of a checked swap.
    if a.invitation_materialized_at is null or a.invitation_send_at>now()
      or a.response_due_at<=now() then continue; end if;
    added := private.add_rotation_invitees(a.id,target_period_id);
    -- Until the first enqueue the ordinary scheduler still owns delivery.
    if cardinality(added)=0 or a.invitation_notifications_queued_at is null then continue; end if;

    with recipients as (
      select p.user_id,p.id as person_id from public.people p
      where p.organization_id=a.organization_id and p.id=any(added)
      union
      select g.guardian_user_id,g.person_id from public.person_guardians g
      where g.organization_id=a.organization_id and g.person_id=any(added)
    )
    insert into public.notification_outbox(organization_id,user_id,type,payload)
    select a.organization_id,r.user_id,'activity_invitation',jsonb_build_object(
      'activityId',a.id,'personIds',jsonb_agg(r.person_id order by r.person_id),
      'teamId',a.team_id,'title',a.title,'startsAt',a.starts_at,'location',a.location)
    from recipients r join public.organization_members m
      on m.organization_id=a.organization_id and m.user_id=r.user_id
    group by r.user_id;
  end loop;
end $$;
revoke all on function private.sync_rotation_invitations(uuid) from public,anon,authenticated;

-- A manual invitation wins a uniqueness conflict at normal send time. For a
-- swap, accepting that result could transfer a stale answer or leave a hole.
-- Assert both new links and the retirement of the old ones before commit.
create function private.verify_rotation_swap(offered_id uuid, requested_id uuid)
returns void language plpgsql set search_path='' as $$
begin
  if exists (
    select from private.rotation_assignments retired
    join private.rotation_assignments other
      on other.id=case when retired.id=offered_id then requested_id else offered_id end
    join private.rotation_dispatches d on d.week_id=retired.week_id
    left join private.rotation_assignments replacement on replacement.week_id=d.week_id
      and replacement.person_id=other.person_id and replacement.withdrawn_at is null
    left join private.rotation_invitations link on link.assignment_id=replacement.id
      and link.activity_id=d.activity_id
    left join public.invitations i on i.id=link.invitation_id
      and i.activity_id=d.activity_id and i.person_id=other.person_id
    where retired.id in (offered_id,requested_id)
      and (retired.withdrawn_at is null or i.id is null or i.response<>'pending'
        or exists (select from public.invitations old_invitation
          where old_invitation.activity_id=d.activity_id and old_invitation.person_id=retired.person_id))
  ) then
    raise exception 'Kallelserna har ändrats. Inget byte genomfördes.' using errcode='23514';
  end if;
end $$;
revoke all on function private.verify_rotation_swap(uuid,uuid) from public,anon,authenticated;

-- Existing Telegram snapshots must work for the shared training type as well
-- as local types. Keep recipient, child and generation checks unchanged.
create or replace function messaging.snapshot_telegram_invitations() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.type not in ('activity_invitation','invitation_reminder') then return new; end if;
 insert into messaging.telegram_invitations(outbox_id,invitation_id,user_id,message,expires_at,activity_generation)
 select new.id,i.id,new.user_id,jsonb_build_object(
  'discipline',(select d.key from public.disciplines d where d.id=public.resolve_team_discipline(t.id)),
  'category',at.system_category,'activityType',at.name,
  'person',p.display_name,'team',org.name||' · '||t.name,'activity',a.title,
  'when',to_char(a.starts_at at time zone org.time_zone,'YYYY-MM-DD HH24:MI'),
  'location',coalesce(nullif(a.location,''),'Se Förena'),
  'gathering',coalesce(to_char(a.gathering_at at time zone org.time_zone,'YYYY-MM-DD HH24:MI'),'Se Förena'),
  'due',coalesce(to_char(a.response_due_at at time zone org.time_zone,'YYYY-MM-DD HH24:MI'),'Före aktivitetens slut'),
  'url','/activities/'||a.id::text
 ),least(coalesce(a.response_due_at,a.ends_at),a.ends_at),a.discipline_generation
 from public.invitations i
 join public.activities a on a.id=i.activity_id and a.organization_id=new.organization_id
 join public.people p on p.id=i.person_id and p.organization_id=a.organization_id
 join public.teams t on t.id=a.team_id
 join public.activity_types at on at.id=a.activity_type_id
   and (at.organization_id is null or at.organization_id=a.organization_id)
 join public.organizations org on org.id=a.organization_id
 where a.id::text=new.payload->>'activityId'
  and coalesce(new.payload->'personIds','[]'::jsonb) @> jsonb_build_array(i.person_id)
  and exists(select 1 from messaging.telegram_connections c where c.user_id=new.user_id)
  and (p.user_id=new.user_id or exists(select 1 from public.person_guardians g where g.person_id=p.id and g.guardian_user_id=new.user_id))
  and (new.type<>'invitation_reminder' or i.response='pending');
 return new;
end $$;
