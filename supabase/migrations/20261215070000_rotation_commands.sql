-- Validate the actual sessions (not dates supplied by the browser). Taking
-- the same activity locks as the scheduler orders publication against sending.
create function private.rotation_monday(host_id uuid, first_id uuid, second_id uuid)
returns date language plpgsql set search_path = '' as $$
declare
  monday date;
  today date;
  a record;
  n integer := 0;
begin
  for a in
    select date_trunc('week', s.starts_at at time zone o.time_zone)::date as starts,
      (now() at time zone o.time_zone)::date as local_date
    from public.activities s
    join public.organizations o on o.id = s.organization_id
    join public.activity_types t on t.id = s.activity_type_id and (t.organization_id is null or t.organization_id = s.organization_id)
    where s.team_id = host_id and s.id in (first_id, second_id)
      and s.status = 'published' and t.system_category = 'session'
    order by s.id for update of s
  loop
    n := n + 1;
    if monday is not null and monday <> a.starts then
      raise exception 'Välj två träningar samma vecka' using errcode = '23514';
    end if;
    monday := a.starts;
    today := a.local_date;
  end loop;
  if n <> 2 then
    raise exception 'Välj två publicerade träningar' using errcode = '23514';
  end if;
  if monday <= today then
    raise exception 'Veckan har redan börjat' using errcode = '55000';
  end if;
  return monday;
end;
$$;

create function private.save_rotation_offer(host_id uuid, club_id uuid, cmd jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  w private.rotation_weeks;
  home_id uuid := (cmd->>'homeTeamId')::uuid;
  first_session uuid := (cmd->>'firstId')::uuid;
  second_session uuid := (cmd->>'secondId')::uuid;
  places integer := (cmd->>'capacity')::integer;
  opt_in boolean := (cmd->>'enabled')::boolean;
  monday date;
begin
  if cmd->>'op' = 'offer' then
    if not exists (select from public.teams where id = home_id and organization_id = club_id and id <> host_id) then
      raise exception 'Välj ett annat lag i klubben' using errcode = '23514';
    end if;
    monday := private.rotation_monday(host_id, first_session, second_session);
    insert into private.rotation_weeks(organization_id, home_team_id, host_team_id, week_start,
      first_id, second_id, capacity, enabled)
    values (club_id, home_id, host_id, monday, first_session, second_session, places, opt_in);
    return;
  end if;

  -- A claimed offer shares the period's serialization point with assignment edits.
  perform 1 from private.rotation_periods p join private.rotation_weeks week on week.period_id = p.id
    where week.id = (cmd->>'weekId')::uuid and week.host_team_id = host_id for update of p;
  select * into w from private.rotation_weeks
    where id = (cmd->>'weekId')::uuid and host_team_id = host_id for no key update;
  if not found then raise exception 'Åtkomst saknas' using errcode = '42501'; end if;
  if w.revision is distinct from (cmd->>'revision')::integer then
    raise exception 'Erbjudandet har ändrats' using errcode = '40001';
  end if;
  if private.rotation_monday(host_id, w.first_id, w.second_id) <> w.week_start then
    raise exception 'Träningarna har flyttats' using errcode = '55000';
  end if;
  if places < (select count(*) from private.rotation_assignments where week_id = w.id and withdrawn_at is null) then
    raise exception 'Det finns redan fler tilldelningar' using errcode = '23514';
  end if;
  update private.rotation_weeks set capacity = places, enabled = opt_in, revision = revision + 1 where id = w.id;
  update private.rotation_periods set revision = revision + 1 where id = w.period_id;
end;
$$;

create function private.create_rotation_period(home_id uuid, club_id uuid, cmd jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  chosen uuid[] := array(select value::uuid from jsonb_array_elements_text(cmd->'weekIds'));
  w private.rotation_weeks;
  p private.rotation_periods;
  claimed integer := 0;
begin
  for w in select * from private.rotation_weeks
    where id = any(chosen) and home_team_id = home_id and period_id is null order by id for no key update
  loop
    if private.rotation_monday(w.host_team_id, w.first_id, w.second_id) <> w.week_start then
      raise exception 'Träningarna har flyttats' using errcode = '55000';
    end if;
    if p.id is null then
      insert into private.rotation_periods(organization_id,home_team_id,host_team_id,name)
      values (club_id,home_id,w.host_team_id,btrim(cmd->>'name')) returning * into p;
    elsif w.host_team_id <> p.host_team_id then
      raise exception 'Välj ett arrangerande lag' using errcode = '23514';
    end if;
    update private.rotation_weeks set period_id = p.id, revision = revision + 1 where id = w.id;
    claimed := claimed + 1;
  end loop;
  if claimed = 0 or claimed <> cardinality(chosen) then
    raise exception 'Välj lediga veckor' using errcode = '23514';
  end if;

  insert into private.rotation_members(period_id, person_id)
    select p.id, gm.person_id from public.team_group_members gm
    join public.team_groups g on g.id = gm.group_id
    where g.id = (cmd->>'groupId')::uuid and g.team_id = home_id
      and private.rotation_player(home_id,gm.person_id);
  if not found then raise exception 'Gruppen saknar spelare' using errcode = '23514'; end if;
end;
$$;

-- An assignment can be retired only once. Invalidate all pending proposals
-- touching it, including any competing proposals for the same place.
create function private.retire_rotation(place_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  update private.rotation_assignments set withdrawn_at = now() where id = place_id and withdrawn_at is null;
  if not found then raise exception 'Platsen har ändrats' using errcode = '40001'; end if;
  update private.rotation_swaps set closed_at = now()
    where closed_at is null and place_id in (offered_id,requested_id);
  perform private.notify_rotation(place_id,'withdrawn');
end;
$$;

create function private.assign_rotation(week uuid, player uuid)
returns void language plpgsql set search_path = '' as $$
declare place_id uuid;
begin
  insert into private.rotation_assignments(week_id,person_id) values (week,player) returning id into place_id;
  perform private.notify_rotation(place_id,'assigned');
end;
$$;

create function private.plan_rotation(p private.rotation_periods, cmd jsonb, today date)
returns void language plpgsql set search_path = '' as $$
declare
  w private.rotation_weeks;
  selected uuid[];
  player uuid := (cmd->>'personId')::uuid;
  a uuid;
begin
  if p.revision is distinct from (cmd->>'revision')::integer then
    raise exception 'Perioden har ändrats' using errcode = '40001';
  end if;
  case cmd->>'op'
  when 'member' then
    if (cmd->>'active')::boolean then
      if not private.rotation_player(p.home_team_id,player) then
        raise exception 'Välj en spelare i laget' using errcode = '23514';
      end if;
      insert into private.rotation_members(period_id, person_id) values (p.id,player)
        on conflict (period_id, person_id) do update set active = true;
    else
      if cmd->>'active' is null or exists (
        select from private.rotation_assignments r join private.rotation_weeks rw on rw.id = r.week_id
        where rw.period_id = p.id and rw.week_start > today and r.person_id = player and r.withdrawn_at is null
      ) then raise exception 'Ta först bort framtida tilldelningar' using errcode = '23514'; end if;
      update private.rotation_members set active = false where period_id = p.id and person_id = player;
    end if;
  when 'assign' then
    select * into w from private.rotation_weeks where id = (cmd->>'weekId')::uuid and period_id = p.id for no key update;
    if not found then raise exception 'Ogiltig vecka' using errcode = '23514'; end if;
    if private.rotation_monday(p.host_team_id,w.first_id,w.second_id) <> w.week_start then
      raise exception 'Träningarna har flyttats' using errcode = '55000';
    end if;
    selected := array(select value::uuid from jsonb_array_elements_text(cmd->'personIds'));
    if cmd->'personIds' is null or cardinality(selected) > w.capacity or cardinality(selected) <> (
      select count(*) from private.rotation_members m
      where m.period_id = p.id and m.active and m.person_id = any(selected)
        and private.rotation_player(p.home_team_id,m.person_id)
    ) then raise exception 'Kontrollera spelare och platser' using errcode = '23514'; end if;
    for a in select id from private.rotation_assignments
      where week_id = w.id and withdrawn_at is null and not (person_id = any(selected))
    loop
      perform private.retire_rotation(a);
    end loop;
    foreach player in array selected loop
      if not exists (select from private.rotation_assignments
        where week_id = w.id and person_id = player and withdrawn_at is null) then
        perform private.assign_rotation(w.id,player);
      end if;
    end loop;
  when 'publish' then
    if p.published_at is not null then raise exception 'Redan publicerad' using errcode = '40001'; end if;
    for w in select * from private.rotation_weeks where period_id = p.id order by id for no key update loop
      if private.rotation_monday(p.host_team_id,w.first_id,w.second_id) <> w.week_start then
        raise exception 'Träningarna har flyttats' using errcode = '55000';
      end if;
    end loop;
    if not exists (
      select from private.rotation_assignments r join private.rotation_weeks rw on rw.id = r.week_id
      where rw.period_id = p.id and r.withdrawn_at is null
    ) or exists (
      select from private.rotation_assignments r join private.rotation_weeks rw on rw.id = r.week_id
      where rw.period_id = p.id and r.withdrawn_at is null and not private.rotation_player(p.home_team_id,r.person_id)
    ) then raise exception 'Kontrollera spelarnas lagtillhörighet' using errcode = '23514'; end if;
    update private.rotation_periods set published_at = now() where id = p.id;
    perform private.notify_rotation(r.id,'assigned')
      from private.rotation_assignments r join private.rotation_weeks rw on rw.id = r.week_id
      where rw.period_id = p.id and r.withdrawn_at is null;
  end case;
end;
$$;

-- Caller holds the period lock. The initial proposal is the first family's
-- consent. The second consent is valid only for the same two live places.
create function private.swap_rotation(p private.rotation_periods, cmd jsonb, today date)
returns void language plpgsql set search_path = '' as $$
declare
  proposal private.rotation_swaps;
  offered private.rotation_assignments;
  requested private.rotation_assignments;
  first_week private.rotation_weeks;
  second_week private.rotation_weeks;
  op text := cmd->>'op';
begin
  if op = 'propose' then
    proposal.offered_id := (cmd->>'offeredId')::uuid;
    proposal.requested_id := (cmd->>'requestedId')::uuid;
  else
    select * into proposal from private.rotation_swaps where id = (cmd->>'swapId')::uuid for update;
    if not found or proposal.closed_at is not null then
      raise exception 'Förslaget är inaktuellt' using errcode = '40001';
    end if;
  end if;
  select * into offered from private.rotation_assignments where id = proposal.offered_id;
  select * into requested from private.rotation_assignments where id = proposal.requested_id;
  if op = 'close' then
    if not (private.rotation_family(offered.person_id) or private.rotation_family(requested.person_id)) then
      raise exception 'Åtkomst saknas' using errcode = '42501';
    end if;
    update private.rotation_swaps set closed_at = now() where id = proposal.id;
    return;
  end if;
  if op = 'propose' then
    if not private.rotation_family(offered.person_id) or private.rotation_family(requested.person_id) then
      raise exception 'Åtkomst saknas' using errcode = '42501';
    end if;
  elsif not private.rotation_family(requested.person_id) or private.rotation_family(offered.person_id)
    or proposal.proposed_by is null or proposal.proposed_by = auth.uid()
    or not exists (
      select from public.organization_members m
      where m.user_id = proposal.proposed_by and m.organization_id = p.organization_id and (
        exists (select from public.people where id = offered.person_id and user_id = m.user_id)
        or exists (select from public.person_guardians where person_id = offered.person_id and guardian_user_id = m.user_id)
      )
    ) then
    raise exception 'Åtkomst saknas' using errcode = '42501';
  end if;

  select * into first_week from private.rotation_weeks where id = offered.week_id;
  select * into second_week from private.rotation_weeks where id = requested.week_id;
  if first_week.period_id is distinct from p.id or second_week.period_id is distinct from p.id
    or first_week.id = second_week.id or offered.person_id = requested.person_id then
    raise exception 'Välj två veckor i samma period' using errcode = '23514';
  end if;
  if least(first_week.week_start,second_week.week_start) <= today then
    raise exception 'Veckan har redan börjat' using errcode = '55000';
  end if;
  if offered.withdrawn_at is not null or requested.withdrawn_at is not null or exists (
    select from private.rotation_assignments a where a.withdrawn_at is null and (
      (a.person_id = offered.person_id and a.week_id = requested.week_id) or
      (a.person_id = requested.person_id and a.week_id = offered.week_id)
    )
  ) then raise exception 'Tilldelningen har ändrats' using errcode = '40001'; end if;

  if op = 'propose' then
    insert into private.rotation_swaps(offered_id,requested_id,proposed_by)
      values (offered.id,requested.id,auth.uid());
    perform private.notify_rotation(requested.id,'proposed');
  else
    perform private.check_rotation_swap(offered.id,requested.id);
    update private.rotation_swaps set accepted_at = now(), accepted_by = auth.uid(), closed_at = now()
      where id = proposal.id;
    perform private.retire_rotation(offered.id);
    perform private.retire_rotation(requested.id);
    perform private.assign_rotation(offered.week_id,requested.person_id);
    perform private.assign_rotation(requested.week_id,offered.person_id);
  end if;
end;
$$;

revoke all on function private.rotation_monday(uuid,uuid,uuid), private.save_rotation_offer(uuid,uuid,jsonb),
  private.create_rotation_period(uuid,uuid,jsonb), private.retire_rotation(uuid), private.assign_rotation(uuid,uuid),
  private.plan_rotation(private.rotation_periods,jsonb,date), private.swap_rotation(private.rotation_periods,jsonb,date)
  from public, anon, authenticated;

create function public.command_rotation(target_team_id uuid, command jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  op text := command->>'op';
  club_id uuid;
  zone text;
  today date;
  plan_id uuid;
  place_id uuid;
  p private.rotation_periods;
  a private.rotation_assignments;
  w private.rotation_weeks;
begin
  select o.id, o.time_zone into club_id, zone from public.teams t
    join public.organizations o on o.id = t.organization_id where t.id = target_team_id;
  if auth.uid() is null or club_id is null or not public.is_organization_member(club_id) then
    raise exception 'Åtkomst saknas' using errcode = '42501';
  end if;
  if op is null or op not in ('offer','updateOffer','create','member','assign','publish',
                              'withdraw','flag','propose','accept','close') then
    raise exception 'Ogiltig åtgärd' using errcode = '22023';
  end if;
  if op not in ('withdraw','propose','accept','close') and not private.rotation_manager(target_team_id) then
    raise exception 'Åtkomst saknas' using errcode = '42501';
  end if;

  if op in ('offer','updateOffer') then
    perform private.save_rotation_offer(target_team_id,club_id,command);
  elsif op = 'create' then
    perform private.create_rotation_period(target_team_id,club_id,command);
  else
    if op in ('member','assign','publish') then
      plan_id := (command->>'periodId')::uuid;
    else
      if op in ('accept','close') then
        select offered_id into place_id from private.rotation_swaps where id = (command->>'swapId')::uuid;
      elsif op = 'propose' then
        place_id := (command->>'offeredId')::uuid;
      else
        place_id := (command->>'assignmentId')::uuid;
      end if;
      select week.period_id into plan_id from private.rotation_weeks week
        join private.rotation_assignments r on r.week_id = week.id where r.id = place_id;
    end if;

    -- Re-read all mutable facts *after* serializing with other edits/accepts.
    select * into p from private.rotation_periods where id = plan_id and home_team_id = target_team_id
      and organization_id = club_id for update;
    if not found or (p.published_at is null and op not in ('member','assign','publish')) then
      raise exception 'Åtkomst saknas' using errcode = '42501';
    end if;
    today := (clock_timestamp() at time zone zone)::date;
    if op in ('member','assign','publish') then
      perform private.plan_rotation(p,command,today);
    elsif op in ('propose','accept','close') then
      perform private.swap_rotation(p,command,today);
    else
      select * into a from private.rotation_assignments where id = place_id and withdrawn_at is null;
      if not found then raise exception 'Tilldelningen är inaktuell' using errcode = '40001'; end if;
      if op = 'flag' then
        if (command->>'offerAgain')::boolean and not private.rotation_missed(a.id) then
          raise exception 'Ingen registrerad frånvaro' using errcode = '23514';
        end if;
        update private.rotation_assignments set offer_again = (command->>'offerAgain')::boolean where id = a.id;
      else
        if not private.rotation_family(a.person_id) then
          raise exception 'Åtkomst saknas' using errcode = '42501';
        end if;
        select * into w from private.rotation_weeks where id = a.week_id;
        if w.week_start <= today then raise exception 'Veckan har börjat' using errcode = '55000'; end if;
        perform private.retire_rotation(a.id);
      end if;
    end if;
    if op in ('member','assign','publish','accept','withdraw') then
      update private.rotation_periods set revision = revision + 1 where id = p.id;
      if op = 'publish' or (p.published_at is not null and op <> 'member') then
        perform private.sync_rotation_invitations(p.id);
        if op = 'accept' then
          perform private.verify_rotation_swap(s.offered_id,s.requested_id) from private.rotation_swaps s
            where s.id = (command->>'swapId')::uuid;
        end if;
      end if;
    end if;
  end if;
  insert into public.audit_log(organization_id, actor_user_id, action, entity_type, entity_id, details)
    values (club_id, auth.uid(), 'rotation.' || op, 'team', target_team_id::text,
      jsonb_strip_nulls(jsonb_build_object('periodId', plan_id, 'assignmentId', place_id)));
end;
$$;
revoke all on function public.command_rotation(uuid,jsonb) from public, anon;
grant execute on function public.command_rotation(uuid,jsonb) to authenticated;

-- A cancelled training stays in the week. A physical deletion before dispatch
-- removes the offer via its FK. Notify before that cascade erases the links.
create function private.rotation_session_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  w private.rotation_weeks;
  local_monday date;
begin
  for w in select * from private.rotation_weeks where old.id in (first_id,second_id) order by id loop
    if tg_op = 'UPDATE' then
      select date_trunc('week',new.starts_at at time zone o.time_zone)::date into local_monday
      from public.organizations o where o.id = w.organization_id;
      if new.team_id is distinct from w.host_team_id or new.status = 'draft' or local_monday <> w.week_start
        or not exists (select from public.activity_types where id = new.activity_type_id and system_category = 'session')
      then
        if w.period_id is null then
          delete from private.rotation_weeks where id = w.id;
          continue;
        end if;
        raise exception 'Träningen ingår i en rotationsvecka' using errcode = '55000';
      end if;
    end if;
    if w.period_id is null then continue; end if;
    update private.rotation_periods set revision = revision + 1 where id = w.period_id;
    if tg_op = 'DELETE' then
      perform private.retire_rotation(id) from private.rotation_assignments
        where week_id = w.id and withdrawn_at is null;
      perform private.sync_rotation_invitations(w.period_id);
    else
      perform private.notify_rotation(id,'changed') from private.rotation_assignments
        where week_id = w.id and withdrawn_at is null;
    end if;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.rotation_session_change() from public, anon, authenticated;
create trigger rotation_session_delete before delete on public.activities
  for each row execute function private.rotation_session_change();
create trigger rotation_session_edit before update on public.activities
  for each row when (
    (old.team_id,old.activity_type_id,old.status,old.starts_at,old.ends_at,old.location)
      is distinct from (new.team_id,new.activity_type_id,new.status,new.starts_at,new.ends_at,new.location)
  ) execute function private.rotation_session_change();
