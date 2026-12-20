-- A week is scoped to the home team. Without a week the assistant needs
-- only accepted, ongoing/upcoming activities to evaluate possible conflicts.
create function public.read_rotation_calendar(target_team_id uuid, first_day date default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  club_id uuid;
  zone_name text;
  period_start timestamptz;
  period_end timestamptz;
  result jsonb;
begin
  if auth.uid() is null or not public.has_team_permission(target_team_id, 'team.view')
      or not public.has_team_permission(target_team_id, 'invitation.manage') then
    raise exception 'Behörighet att läsa lagets kallelser saknas' using errcode = '42501';
  end if;
  select o.id, o.time_zone into strict club_id, zone_name
  from public.teams t join public.organizations o on o.id = t.organization_id
  where t.id = target_team_id;

  period_start := coalesce(first_day::timestamp at time zone zone_name, now());
  period_end := coalesce((first_day + 7)::timestamp at time zone zone_name, 'infinity'::timestamptz);

  with candidates as (
    select a.id, a.team_id, t.name as team_name, a.title, a.location,
      a.starts_at, a.ends_at, a.status, a.invitation_send_at,
      (a.starts_at at time zone zone_name)::date as activity_day
    from public.activities a
    join public.teams t on t.id = a.team_id and t.organization_id = club_id
    left join public.activity_types kind on kind.id = a.activity_type_id
      and (kind.organization_id = club_id or kind.organization_id is null)
    where a.organization_id = club_id and a.starts_at < period_end and a.ends_at > period_start
      and (a.status = 'published' or (first_day is not null and a.status = 'cancelled'))
      and (a.team_id = target_team_id or kind.system_category in ('session','competition'))
  ), participants as (
    select a.id, jsonb_agg(jsonb_build_object(
      'personId', p.id, 'name', p.display_name, 'response', i.response
    ) order by p.display_name, p.id) as players
    from candidates a
    join public.invitations i on i.activity_id = a.id and i.organization_id = club_id
    join public.people p on p.id = i.person_id and p.organization_id = club_id
    where (a.invitation_send_at is null or a.invitation_send_at <= now())
      and (first_day is not null or i.response = 'accepted')
      and exists (
        select from public.memberships m
        where m.organization_id = club_id and m.team_id = target_team_id
          and m.person_id = i.person_id and m.role = 'participant'
          and m.starts_on <= a.activity_day and (m.ends_on is null or m.ends_on >= a.activity_day)
      )
    group by a.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'teamName', a.team_name, 'title', a.title, 'location', a.location,
    'startsAt', a.starts_at, 'endsAt', a.ends_at, 'status', a.status,
    'players', coalesce(p.players, '[]'::jsonb)
  ) order by a.starts_at, a.id), '[]'::jsonb) into result
  from candidates a left join participants p on p.id = a.id
  where (first_day is not null and a.team_id = target_team_id) or p.id is not null;

  insert into public.audit_log(organization_id, actor_user_id, action, entity_type, entity_id, details)
  values (club_id, auth.uid(), 'rotation.calendar_read', 'team', target_team_id::text,
    jsonb_build_object('firstDay', first_day, 'activityCount', jsonb_array_length(result)));
  return result;
end;
$$;
revoke all on function public.read_rotation_calendar(uuid,date) from public, anon;
grant execute on function public.read_rotation_calendar(uuid,date) to authenticated;
