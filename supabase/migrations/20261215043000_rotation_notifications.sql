-- A schedule update is distinct from an invitation. The change and delivery
-- decision commit together, with no person names or other families' details
-- in the outbox. Opening the link requires a fresh, authorized schedule read.
create unique index rotation_notification_event_idx
  on public.notification_outbox ((payload ->> 'eventKey'), user_id)
  where type = 'rotation_update';

create function private.notify_rotation(target_assignment_id uuid, event_name text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  assignment record;
  description text;
begin
  select a.id, a.person_id, w.organization_id, w.week_start,
         format('/o/%s/t/%s/rotation', org.slug, home.slug) as path
    into assignment
  from private.rotation_assignments a
  join private.rotation_weeks w on w.id = a.week_id
  join private.rotation_periods p on p.id = w.period_id and p.organization_id = w.organization_id
  join public.organizations org on org.id = w.organization_id
  join public.teams home on home.id = w.home_team_id and home.organization_id = org.id
  where a.id = target_assignment_id and p.published_at is not null
    and (a.withdrawn_at is not null) = (event_name = 'withdrawn');

  if not found then return; end if;

  case event_name
    when 'assigned' then
      description := 'En ny vecka har lagts till i ditt rotationsschema.';
    when 'withdrawn' then
      description := 'En vecka har tagits bort från ditt rotationsschema.';
      update public.notification_outbox set status = 'cancelled'
      where type = 'rotation_update' and payload ->> 'eventKey' = 'assigned:' || assignment.id
        and status in ('pending', 'failed');
    when 'changed' then
      description := 'Tid, plats eller status har ändrats för en rotationsträning.';
    when 'proposed' then
      description := 'Du har fått ett förslag om att byta rotationsvecka.';
    else
      raise exception 'Unknown rotation notification' using errcode = '22023';
  end case;

  description := description || ' Veckan börjar ' || to_char(assignment.week_start, 'YYYY-MM-DD')
                 || '. Öppna rotationsträningen i Förena för aktuellt schema.';

  with recipients as (
    select person.user_id
    from public.people person
    where person.id = assignment.person_id and person.organization_id = assignment.organization_id
    union
    select guardian.guardian_user_id
    from public.person_guardians guardian
    where guardian.person_id = assignment.person_id and guardian.organization_id = assignment.organization_id
  ), events as (
    select event_name || ':' || assignment.id ||
           case when event_name = 'changed' then ':' || txid_current()::text else '' end as key
    where event_name <> 'proposed'
    union all
    -- Several families can request the same week. Each proposal has its own key.
    select event_name || ':' || swap.id
    from private.rotation_swaps swap
    where event_name = 'proposed' and swap.requested_id = assignment.id
      and swap.proposed_by = auth.uid() and swap.closed_at is null
  )
  insert into public.notification_outbox(organization_id, user_id, type, payload, message)
  select member.organization_id, member.user_id, 'rotation_update',
         jsonb_build_object('eventKey', events.key, 'reason', event_name),
         jsonb_build_object('subject', 'Rotationsträning', 'text', description,
                            'url', assignment.path, 'tag', 'rotation:' || events.key)
  from recipients
  join public.organization_members member on member.user_id = recipients.user_id
                                        and member.organization_id = assignment.organization_id
  cross join events
  on conflict do nothing;
end;
$$;
revoke all on function private.notify_rotation(uuid, text) from public, anon, authenticated;

-- Closing or superseding a proposal before delivery retires its pending notice.
create function private.close_rotation_notification()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.notification_outbox set status = 'cancelled'
  where type = 'rotation_update' and payload ->> 'eventKey' = 'proposed:' || new.id
    and status in ('pending', 'failed');
  return new;
end;
$$;
revoke all on function private.close_rotation_notification() from public, anon, authenticated;

create trigger close_rotation_notification after update of closed_at on private.rotation_swaps
for each row when (old.closed_at is null and new.closed_at is not null)
execute function private.close_rotation_notification();
