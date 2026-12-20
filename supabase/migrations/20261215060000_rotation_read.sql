-- Use the host's roster to distinguish an explicit absence from a missing
-- report, an outstanding partial mark or a player never added to the session.
create function private.rotation_outcomes(target_assignment_id uuid)
returns table(activity_id uuid, starts_at timestamptz, ends_at timestamptz,
  cancelled boolean, response text, attendance text)
language sql stable set search_path = '' as $$
  select a.id, a.starts_at, a.ends_at, a.status = 'cancelled',
    case when a.invitation_send_at is null or a.invitation_send_at <= now() then r.response end,
    -- Withdrawing a guest invitation removes the child from the live roster.
    -- Keep any explicit mark. Never infer absence for someone off that roster.
    coalesce(r.attendance, (
      select case when present.person_id is not null then 'present' else mark.attendance end
      from public.activity_attendance_reports report
      left join public.activity_attendance_records present
        on present.report_id = report.id and present.person_id = assigned.person_id
      left join public.activity_attendance_exceptions mark
        on mark.report_id = report.id and mark.person_id = assigned.person_id
      where report.activity_id = a.id and plan.published_at is not null
    ), 'unknown')
  from private.rotation_assignments assigned
  join private.rotation_weeks w on w.id = assigned.week_id
  join private.rotation_periods plan on plan.id = w.period_id
  join public.activities a on a.id in (w.first_id, w.second_id)
    and a.team_id = w.host_team_id and a.organization_id = w.organization_id
  left join lateral private.activity_attendance_roster(a, true) r
    on r.person_id = assigned.person_id and plan.published_at is not null
  where assigned.id = target_assignment_id and assigned.withdrawn_at is null
    and a.status in ('published', 'cancelled')
$$;
revoke all on function private.rotation_outcomes(uuid) from public, anon, authenticated;

-- A declined invitation or missing report never justifies a new offer on its own.
-- Use the same order as the session pair, including when a session is rescheduled.
create function private.rotation_followup(target_assignment_id uuid)
returns table(outcomes jsonb, missed boolean)
language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('response', response, 'attendance', attendance)
      order by starts_at, activity_id),
    count(*) = 2 and max(ends_at) <= now()
    and bool_or(not cancelled and attendance = 'absent')
  from private.rotation_outcomes(target_assignment_id)
$$;
revoke all on function private.rotation_followup(uuid) from public, anon, authenticated;

create function private.rotation_missed(target_assignment_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select missed from private.rotation_followup(target_assignment_id)
$$;
revoke all on function private.rotation_missed(uuid) from public, anon, authenticated;

create function private.rotation_training(a public.activities)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'title', a.title, 'startsAt', a.starts_at, 'endsAt', a.ends_at,
    'location', a.location, 'cancelled', a.status = 'cancelled'
  )
$$;
revoke all on function private.rotation_training(public.activities) from public, anon, authenticated;

create function private.rotation_week_details(w private.rotation_weeks, today date)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', w.id, 'weekStart', w.week_start, 'started', w.week_start <= today,
    'capacity', w.capacity, 'enabled', w.enabled, 'revision', w.revision, 'periodId', w.period_id,
    'home', jsonb_build_object('id', home.id, 'name', home.name),
    'host', jsonb_build_object('id', host.id, 'name', host.name),
    'sessions', array(
      select private.rotation_training(a)
      from public.activities a
      where a.id in (w.first_id, w.second_id) and a.team_id = host.id
        and a.organization_id = w.organization_id and a.status in ('published', 'cancelled')
      order by a.starts_at, a.id
    )
  )
  from public.teams home, public.teams host
  where home.id = w.home_team_id and home.organization_id = w.organization_id
    and host.id = w.host_team_id and host.organization_id = w.organization_id
$$;
revoke all on function private.rotation_week_details(private.rotation_weeks, date) from public, anon, authenticated;

-- Only the home team's manager sees its plans, snapshots and follow-up.
create function private.rotation_plan(plan private.rotation_periods, today date)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', plan.id, 'name', plan.name, 'revision', plan.revision,
    'published', plan.published_at is not null,
    'host', jsonb_build_object('id', host.id, 'name', host.name),
    'members', array(
      select jsonb_build_object('id', p.id, 'name', p.display_name)
      from private.rotation_members m
      join public.people p on p.id = m.person_id and p.organization_id = plan.organization_id
      where m.period_id = plan.id and m.active
      order by p.display_name, p.id
    ),
    'weeks', array(
      select private.rotation_week_details(w, today) || jsonb_build_object('assignments', array(
        select jsonb_build_object(
          'id', assigned.id, 'person', jsonb_build_object('id', p.id, 'name', p.display_name),
          'outcomes', f.outcomes, 'offerAgain', assigned.offer_again, 'missed', f.missed
        )
        from private.rotation_assignments assigned
        join public.people p on p.id = assigned.person_id and p.organization_id = plan.organization_id
        cross join lateral private.rotation_followup(assigned.id) f
        where assigned.week_id = w.id and assigned.withdrawn_at is null
        order by p.display_name, assigned.id
      ))
      from private.rotation_weeks w
      where w.period_id = plan.id and w.organization_id = plan.organization_id
        and w.home_team_id = plan.home_team_id and w.host_team_id = host.id
      order by w.week_start, w.id
    )
  )
  from public.teams host
  where host.id = plan.host_team_id and host.organization_id = plan.organization_id
$$;
revoke all on function private.rotation_plan(private.rotation_periods, date) from public, anon, authenticated;

-- Evaluate only the signed-in family's child against the *prospective* sessions.
-- Half-open intervals avoid warning for consecutive, non-overlapping activities.
create function private.rotation_conflicts(target_week_id uuid, player_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'sessionId', session.id, 'activity', private.rotation_training(other)
  ) order by session.starts_at, other.starts_at, other.id), '[]'::jsonb)
  from private.rotation_weeks w
  join public.activities session on session.id in (w.first_id, w.second_id)
    and session.organization_id = w.organization_id and session.team_id = w.host_team_id
  join public.invitations i on i.person_id = player_id and i.organization_id = w.organization_id
    and i.response = 'accepted'
  join public.activities other on other.id = i.activity_id and other.organization_id = w.organization_id
    and other.id <> session.id and other.status = 'published'
    and (other.invitation_send_at is null or other.invitation_send_at <= now())
    and other.starts_at < session.ends_at and session.starts_at < other.ends_at
  where w.id = target_week_id and session.status = 'published' and private.rotation_family(player_id)
$$;
revoke all on function private.rotation_conflicts(uuid, uuid) from public, anon, authenticated;

-- Family choices identify another assignment, never its player or their answers.
-- A child cannot receive a second seat in a week they already have.
create function private.rotation_family_schedule(target_team_id uuid, today date)
returns jsonb language sql stable set search_path = '' as $$
  with occupied as (
    select a.id, a.person_id, private.rotation_family(a.person_id) as own,
      w.id as week_id, w.week_start, w.period_id, p.name as period_name
    from private.rotation_weeks w
    join private.rotation_periods p on p.id = w.period_id and p.organization_id = w.organization_id
      and p.home_team_id = w.home_team_id and p.host_team_id = w.host_team_id
    join private.rotation_assignments a on a.week_id = w.id and a.withdrawn_at is null
    where w.home_team_id = target_team_id and p.published_at is not null
  ), family_weeks as (
    select w.id, private.rotation_week_details(w, today) as offer
    from private.rotation_weeks w
    where w.period_id in (select period_id from occupied where own)
  ), alternatives as (
    select child.id, other.id as other_id, other.week_start, jsonb_build_object(
      'assignmentId', other.id, 'weekStart', other.week_start,
      'sessions', alternative.offer->'sessions',
      'conflicts', private.rotation_conflicts(other.week_id, child.person_id)
    ) as choice
    from occupied child
    join occupied other on other.period_id = child.period_id and other.week_id <> child.week_id
    join family_weeks original on original.id = child.week_id
    join family_weeks alternative on alternative.id = other.week_id
    where child.own and not other.own and child.week_start > today and other.week_start > today
      and not (original.offer->'sessions' @> '[{"cancelled":true}]')
      and not (alternative.offer->'sessions' @> '[{"cancelled":true}]')
      and not exists (
        select from occupied duplicate
        where (duplicate.week_id = child.week_id and duplicate.person_id = other.person_id)
           or (duplicate.week_id = other.week_id and duplicate.person_id = child.person_id)
      )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', child.week_id, 'weekStart', child.week_start, 'started', child.week_start <= today,
    'sessions', schedule.offer->'sessions', 'host', schedule.offer->'host',
    'assignmentId', child.id, 'person', jsonb_build_object('id', p.id, 'name', p.display_name),
    'period', jsonb_build_object('id', child.period_id, 'name', child.period_name),
    'options', array(
      select alt.choice from alternatives alt where alt.id = child.id
      order by alt.week_start, alt.other_id
    ),
    'swaps', array(
      select jsonb_build_object('id', s.id, 'incoming', s.requested_id = child.id, 'other', alt.choice)
      from alternatives alt
      join private.rotation_swaps s on (s.offered_id = alt.id and s.requested_id = alt.other_id)
        or (s.requested_id = alt.id and s.offered_id = alt.other_id)
      where alt.id = child.id and s.closed_at is null and s.accepted_at is null
      order by alt.week_start, s.id
    )
  ) order by child.week_start, p.display_name, child.id), '[]'::jsonb)
  from occupied child
  join public.people p on p.id = child.person_id
  join family_weeks schedule on schedule.id = child.week_id
  where child.own
$$;
revoke all on function private.rotation_family_schedule(uuid, date) from public, anon, authenticated;

create function public.read_rotation(target_team_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  club_id uuid;
  zone_name text;
  today date;
  can_manage boolean;
  family jsonb;
  result jsonb;
begin
  select o.id, o.time_zone into club_id, zone_name
  from public.teams t join public.organizations o on o.id = t.organization_id
  where t.id = target_team_id;
  if auth.uid() is null or club_id is null or not public.is_organization_member(club_id) then
    raise exception 'Åtkomst saknas' using errcode = '42501';
  end if;
  today := (now() at time zone zone_name)::date;
  can_manage := coalesce(private.rotation_manager(target_team_id), false);
  family := private.rotation_family_schedule(target_team_id, today);
  if not can_manage and jsonb_array_length(family) = 0
    and not public.has_team_permission(target_team_id, 'team.view')
    and not exists (
      select from public.memberships m
      where m.organization_id = club_id and m.team_id = target_team_id and m.role = 'participant'
        and m.starts_on <= today and (m.ends_on is null or m.ends_on >= today)
        and private.rotation_family(m.person_id)
    )
  then
    raise exception 'Åtkomst saknas' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'timeZone', zone_name, 'canManage', can_manage, 'family', family,
    'teams', array(
      select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t
      where can_manage and t.organization_id = club_id and t.id <> target_team_id
      order by t.name, t.id
    ),
    'players', array(
      select jsonb_build_object('id', p.id, 'name', p.display_name)
      from public.memberships m join public.people p on p.id = m.person_id and p.organization_id = club_id
      where can_manage and m.team_id = target_team_id and m.role = 'participant'
        and m.starts_on <= today and (m.ends_on is null or m.ends_on >= today)
      order by p.display_name, p.id
    ),
    'groups', array(
      select jsonb_build_object('id', g.id, 'name', g.name)
      from public.team_groups g
      where can_manage and g.organization_id = club_id and g.team_id = target_team_id
      order by g.name, g.id
    ),
    'sessions', array(
      select private.rotation_training(a)
      from public.activities a join public.activity_types kind on kind.id = a.activity_type_id
      where can_manage and a.organization_id = club_id and a.team_id = target_team_id
        and kind.system_category = 'session' and a.status = 'published'
        and a.starts_at >= ((date_trunc('week', today::timestamp) + interval '7 days') at time zone zone_name)
      order by a.starts_at, a.id
    ),
    'offers', array(
      select private.rotation_week_details(w, today)
      from private.rotation_weeks w
      where can_manage and w.organization_id = club_id
        and (w.host_team_id = target_team_id or (w.home_team_id = target_team_id and w.period_id is null))
      order by w.week_start, w.id
    ),
    'periods', array(
      select private.rotation_plan(plan, today)
      from private.rotation_periods plan
      where can_manage and plan.organization_id = club_id and plan.home_team_id = target_team_id
      order by plan.published_at desc nulls first, plan.id
    )
  ) into result;
  insert into public.audit_log(organization_id, actor_user_id, action, entity_type, entity_id, details)
  values (club_id, auth.uid(), 'rotation.read', 'team', target_team_id::text,
    jsonb_build_object('canManage', can_manage, 'familyWeeks', jsonb_array_length(family)));
  return result;
end $$;
revoke all on function public.read_rotation(uuid) from public, anon;
grant execute on function public.read_rotation(uuid) to authenticated;
