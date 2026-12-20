-- A calendar client cannot maintain a web session. Only the digest of the
-- current, revocable read link is stored. The caller cannot select an owner.
create table private.calendar_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$')
);
alter table private.calendar_subscriptions enable row level security;
revoke all on private.calendar_subscriptions from public, anon, authenticated, service_role;

create function private.calendar_account_active(owner_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = owner_id and u.email_confirmed_at is not null and not coalesce(u.is_anonymous, false)
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
  );
$$;
revoke all on function private.calendar_account_active(uuid) from public, anon, authenticated, service_role;

create function public.set_calendar_subscription(token_hash text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if token_hash is null then
    delete from private.calendar_subscriptions where user_id = owner_id;
  elsif not private.calendar_account_active(owner_id) then
    raise exception 'Verified account required' using errcode = '42501';
  else
    insert into private.calendar_subscriptions (user_id, token_hash)
    values (owner_id, token_hash)
    on conflict (user_id) do update set token_hash = excluded.token_hash;
  end if;
end;
$$;
revoke all on function public.set_calendar_subscription(text) from public, anon, service_role;
grant execute on function public.set_calendar_subscription(text) to authenticated;

-- Keep the monthly calendar and the feed on the same audience classification.
create function private.calendar_leaders_only(a public.activities, zone_name text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(
    a.invitation_audience_kind = 'leaders'
    or (a.invitation_audience_kind = 'selection' and a.invitation_audience_roles = array['leader']::text[]
        and cardinality(a.invitation_audience_group_ids) = 0 and cardinality(a.invitation_audience_responsibility_type_ids) = 0)
    or (exists (select 1 from public.invitations i where i.activity_id = a.id)
        and not exists (
          select 1 from public.invitations i where i.activity_id = a.id
            and not exists (
              select 1 from public.memberships m
              where m.person_id = i.person_id and m.team_id = a.team_id and m.role = 'leader'
                and m.starts_on <= (a.starts_at at time zone zone_name)::date
                and (m.ends_on is null or m.ends_on >= (a.starts_at at time zone zone_name)::date)
            )
        )), false);
$$;
revoke all on function private.calendar_leaders_only(public.activities, text) from public, anon, authenticated, service_role;

create or replace function public.calendar_activity_audiences(target_activity_ids uuid[])
returns table(activity_id uuid, leaders_only boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, private.calendar_leaders_only(a, o.time_zone)
  from public.activities a join public.organizations o on o.id = a.organization_id
  where auth.uid() is not null and a.id = any(target_activity_ids)
    and public.is_organization_member(a.organization_id);
$$;

-- Single snapshot for both transports. No administrative roster, private
-- comments, contact details, attendance or future response data in the result.
create function private.personal_calendar_rows(owner_id uuid) returns jsonb
language plpgsql stable strict set search_path = '' as $$
declare
  result jsonb;
begin
  if not private.calendar_account_active(owner_id) then
    return null;
  end if;
  with family as (
    select p.id, p.organization_id, p.user_id is not distinct from owner_id as is_self
    from public.organization_members om
    join public.people p on p.organization_id = om.organization_id
    where om.user_id = owner_id and (
      p.user_id = owner_id or exists (
        select 1 from public.person_guardians g
        where g.organization_id = p.organization_id and g.person_id = p.id and g.guardian_user_id = owner_id
      )
    )
  ), visible as (
    select a.id as activity_id, p.id as person_id, a.title, a.location, a.starts_at, a.ends_at, a.status,
      case when sent then i.id end as invitation_id,
      case when sent then i.response end as response,
      greatest(a.updated_at, case when sent then greatest(i.created_at, a.invitation_send_at, i.responded_at,
        (select max(e.created_at) from public.activity_events e
         where e.invitation_id = i.id and e.event_type = 'invitation_response_changed')) end) as modified_at
    from family p
    join public.organizations o on o.id = p.organization_id
    join public.activities a on a.organization_id = p.organization_id
    left join public.invitations i on i.activity_id = a.id and i.person_id = p.id
    cross join lateral (select (a.starts_at at time zone o.time_zone)::date as activity_date,
      i.id is not null and (a.invitation_send_at is null or a.invitation_send_at <= now()) as sent) as timing
    where a.team_id is not null and a.status in ('published', 'cancelled') and a.ends_at > now()
      and (p.is_self or not private.calendar_leaders_only(a, o.time_zone))
      and (
        i.id is not null
        or exists (select 1 from public.memberships m
          where m.team_id = a.team_id and m.person_id = p.id
            and m.starts_on <= activity_date and (m.ends_on is null or m.ends_on >= activity_date))
        or (p.is_self and exists (select 1 from public.team_access_assignments x
          where x.team_id = a.team_id and x.person_id = p.id
            and x.starts_on <= activity_date and (x.ends_on is null or x.ends_on >= activity_date)))
        or (a.status = 'published' and exists (select 1 from public.activity_duty_slots s
          join public.activity_duties d on d.id = s.duty_id
          where s.activity_id = a.id and s.person_id = p.id and s.retired_at is null and d.cancelled_at is null))
      )
    order by a.starts_at, a.id, p.id
    limit 20001
  )
  select coalesce(jsonb_agg(visible), '[]'::jsonb) into result from visible;
  if jsonb_array_length(result) > 20000 then
    raise exception 'Calendar too large' using errcode = '54000';
  end if;
  return result;
end;
$$;
revoke all on function private.personal_calendar_rows(uuid) from public, anon, authenticated, service_role;

create function public.read_personal_calendar() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.personal_calendar_rows(auth.uid());
$$;
revoke all on function public.read_personal_calendar() from public, anon, service_role;
grant execute on function public.read_personal_calendar() to authenticated;

create function public.read_calendar_subscription(token_hash text) returns jsonb
language sql stable strict security definer set search_path = '' as $$
  select private.personal_calendar_rows(s.user_id)
  from private.calendar_subscriptions s
  where s.token_hash = $1;
$$;
revoke all on function public.read_calendar_subscription(text) from public, anon, authenticated;
grant execute on function public.read_calendar_subscription(text) to service_role;
