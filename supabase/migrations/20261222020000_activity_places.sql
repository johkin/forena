-- An offer is identified by its activity. Lock the activity before changing its
-- allocation so concurrent confirmations (including MCP) share one capacity check.
revoke execute on function public.command_rotation(uuid,jsonb), public.read_rotation(uuid)
  from public, anon, authenticated;

drop trigger rotation_session_delete on public.activities;
drop trigger rotation_session_edit on public.activities;

create table private.place_offers (
  activity_id uuid primary key references public.activities on delete cascade,
  host_id uuid not null references public.teams on delete cascade,
  capacity integer check (capacity > 0)
);
create table private.place_teams (
  activity_id uuid references private.place_offers on delete cascade,
  team_id uuid references public.teams on delete cascade,
  capacity integer check (capacity > 0),
  primary key (activity_id, team_id)
);
create index place_teams_incoming on private.place_teams(team_id);
create table private.place_policies (
  team_id uuid references public.teams on delete cascade,
  type_id uuid references public.activity_types on delete cascade,
  mode text not null check (mode in ('fair','attendance','custom')),
  months integer not null check (months between 1 and 12),
  instructions text not null check (length(instructions)<=2000 and (mode<>'custom' or btrim(instructions)<>'')),
  primary key (team_id,type_id)
);
create table private.place_reservations (
  activity_id uuid,
  team_id uuid not null,
  person_id uuid references public.people on delete cascade,
  replacement_due_at timestamptz,
  created_at timestamptz not null default now(),
  invited_at timestamptz,
  released text check (released in ('declined','expired','unsent','withdrawn')),
  primary key (activity_id,person_id),
  foreign key (activity_id, team_id) references private.place_teams on delete cascade
);
create index place_player on private.place_reservations(person_id);
alter table private.place_offers enable row level security;
alter table private.place_teams enable row level security;
alter table private.place_reservations enable row level security;
alter table private.place_policies enable row level security;
revoke all on private.place_offers, private.place_teams, private.place_reservations,
  private.place_policies from public, anon, authenticated;

create function private.place_organization(team uuid)
returns uuid language plpgsql stable set search_path='' as $$
declare org uuid;
begin
  select organization_id into org from public.teams where id=team;
  if org is null or auth.uid() is null or not coalesce(public.is_organization_member(org)
      and private.rotation_manager(team),false) then
    raise exception 'Du saknar behörighet i laget.' using errcode='42501';
  end if;
  return org;
end $$;

create or replace function private.invitation_deadline(activity_id uuid, person_id uuid)
returns timestamptz language sql stable security definer set search_path='' as $$
  select case when r.released is null then coalesce(r.replacement_due_at,a.response_due_at) end
  from public.activities a left join private.place_reservations r on r.activity_id=a.id and r.person_id=$2
  where a.id=$1
$$;

-- A deadline takes effect even between two scheduler runs.
create view private.live_places with (security_invoker=true) as
select r.*, coalesce(r.replacement_due_at,a.response_due_at) as due_at,
       coalesce(i.response::text,'reserved') as response
from private.place_reservations r
join private.place_offers o using(activity_id)
join public.activities a on a.id=r.activity_id and a.team_id=o.host_id
left join public.invitations i on i.activity_id=r.activity_id and i.person_id=r.person_id
where r.released is null and a.status='published'
  and (i.response='accepted' or (i.response is distinct from 'declined'
    and coalesce(r.replacement_due_at,a.response_due_at)>now()));
revoke all on private.live_places from public,anon,authenticated;

create function private.notify_free_place()
returns trigger language plpgsql security definer set search_path='' as $$
declare event_id uuid:=gen_random_uuid();
begin
  insert into public.notification_outbox(organization_id,user_id,type,payload,message)
  select org.id,m.user_id,'rotation_update',
    jsonb_build_object('eventKey','free:'||event_id,'reason',new.released),
    jsonb_build_object('subject','Ledig gästplats',
      'text',a.title||' – '||case new.released
        when 'unsent' then 'Kallelsen skickades aldrig eftersom svarstiden gick ut.'
        when 'expired' then 'Svarstiden gick ut utan ett ja.'
        else 'En plats har lämnats tillbaka.' end||' Du kan välja en ersättare i Förena.',
      'url',format('/o/%s/t/%s/rotation',org.slug,t.slug),'tag','places:'||a.id)
  from public.activities a join private.place_offers o on o.activity_id=a.id
  join private.place_teams pt on pt.activity_id=a.id and (o.capacity is not null or pt.team_id=new.team_id)
  join public.teams t on t.id=pt.team_id
  join public.organizations org on org.id=a.organization_id
  join public.organization_members m on m.organization_id=org.id
  where a.id=new.activity_id and a.status='published'
    and private.has_team_permission(t.id,'invitation.manage',m.user_id)
    and private.has_team_permission(t.id,'team.view',m.user_id)
  on conflict do nothing;
  return new;
end $$;
create trigger notify_free_place after update of released on private.place_reservations
  for each row when (old.released is null and new.released is not null)
  execute function private.notify_free_place();

create function private.place_response()
returns trigger language plpgsql security definer set search_path='' as $$
declare r private.place_reservations;
begin
  select * into r from private.place_reservations
  where activity_id=old.activity_id and person_id=old.person_id for update;
  if found then
    if tg_op='DELETE' then
      update private.place_reservations set released='withdrawn'
        where activity_id=r.activity_id and person_id=r.person_id and released is null;
    elsif new.response is distinct from old.response then
      if r.released is not null or (not (old.response='accepted' and new.response='declined')
        and coalesce(private.invitation_deadline(r.activity_id,r.person_id)>clock_timestamp(),false)=false) then
        raise exception 'Platsen är inte längre tillgänglig.' using errcode='23514';
      end if;
      if new.response='declined' then
        update private.place_reservations set released='declined'
          where activity_id=r.activity_id and person_id=r.person_id;
      end if;
    end if;
  end if;
  return case when tg_op='DELETE' then old else new end;
end $$;
create trigger place_response after update of response or delete on public.invitations
  for each row execute function private.place_response();

-- Keep pending invitations for history. A never delivered job has no selection
-- history. Lock responses first so a concurrent, timely acceptance wins.
create function private.expire_places(target uuid default null)
returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.invitations i join private.place_reservations r using(activity_id,person_id)
    join public.activities a on a.id=r.activity_id
    where r.released is null and (target is null or a.id=target) and i.response<>'accepted'
      and coalesce(r.replacement_due_at,a.response_due_at,'-infinity')<=now()
    order by i.id for update of i;
  update private.place_reservations r set released=case
    when r.invited_at is null or exists (
      select from public.notification_outbox n
      where n.type='activity_invitation' and n.payload->>'activityId'=r.activity_id::text
        and n.payload->'personIds' ? r.person_id::text
      having bool_and(n.sent_at is null and n.status in ('cancelled','failed','pending','processing'))
    ) then 'unsent' else 'expired' end
  from public.activities a where a.id=r.activity_id and (target is null or a.id=target)
    and r.released is null and coalesce(r.replacement_due_at,a.response_due_at,'-infinity')<=now()
    and not exists(select from public.invitations i where i.activity_id=a.id and i.person_id=r.person_id
      and i.response='accepted');
end $$;

-- Editing an activity between scheduler ticks must never revive an expired
-- reservation. Resolve outstanding invitations against the previous deadline.
create function private.close_previous_deadline()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.response_due_at<=now() then perform private.expire_places(old.id); end if;
  return new;
end $$;
revoke all on function private.close_previous_deadline() from public,anon,authenticated;
create trigger close_previous_deadline before update of response_due_at on public.activities
  for each row when (new.response_due_at is distinct from old.response_due_at)
  execute function private.close_previous_deadline();

-- Materialize only uninvited guests. For a scheduled batch the ordinary queue
-- groups all children for each guardian. A later addition queues only new people.
create function private.send_places(a public.activities, queue_now boolean)
returns integer language plpgsql set search_path='' as $$
declare added uuid[];
begin
  with inserted as (
    insert into public.invitations(organization_id,activity_id,person_id,activity_role)
    select a.organization_id,a.id,r.person_id,'participant' from private.live_places r
      where r.activity_id=a.id and r.invited_at is null and r.due_at<=a.starts_at
        and r.due_at>clock_timestamp()
    on conflict(activity_id,person_id) do nothing returning person_id
  ) select array(select person_id from inserted) into added;
  update private.place_reservations r set invited_at=now()
    where r.activity_id=a.id and r.invited_at is null and r.released is null
      and (r.person_id=any(added) or exists(select from public.invitations i
        where i.activity_id=a.id and i.person_id=r.person_id));
  if queue_now and cardinality(added)>0 then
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
      on m.organization_id=a.organization_id and m.user_id=r.user_id group by r.user_id;
  end if;
  return cardinality(added);
end $$;

create or replace function public.materialize_due_activity_invitations(batch_size integer default 100)
returns integer language plpgsql security definer set search_path='' as $$
declare total integer; a public.activities;
begin
  total:=private.materialize_due_activity_invitations(batch_size);
  perform private.expire_places();
  for a in select activity.* from public.activities activity
    where activity.status='published' and activity.starts_at>now()
      and (activity.invitation_send_at is null or activity.invitation_send_at<=now())
      and exists(select from private.live_places r where r.activity_id=activity.id and r.invited_at is null)
    order by activity.id limit greatest(1,least(batch_size,500)) for update skip locked
  loop
    total:=total+private.send_places(a,a.invitation_send_at is null or a.invitation_notifications_queued_at is not null);
  end loop;
  return total;
end $$;

revoke all on function private.place_organization(uuid),private.invitation_deadline(uuid,uuid),
  private.notify_free_place(),private.place_response(),private.expire_places(uuid),
  private.send_places(public.activities,boolean) from public,anon,authenticated;
