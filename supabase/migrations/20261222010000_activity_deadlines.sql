-- A deadline is part of an activity, not an instruction to send. The editor and
-- MCP supply one instant per occurrence. Imports and direct inserts use the same
-- team -> section -> common activity profile when the instant was omitted.
create function private.default_activity_deadline() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  rule text;
  zone text;
  part text[];
begin
  if new.response_due_at is not null then return new; end if;
  select coalesce(td.values->>'responseDueRule',sd.values->>'responseDueRule','start-6h'), o.time_zone
    into strict rule,zone
  from public.organizations o
  left join public.teams t on t.id=new.team_id and t.organization_id=o.id
  left join public.sections s on s.id=t.section_id and s.organization_id=o.id
  left join public.team_discipline_defaults td on td.team_id=t.id and td.discipline_id=s.discipline_id
    and td.activity_type_id=new.activity_type_id
  left join public.section_discipline_defaults sd on sd.section_id=s.id and sd.discipline_id=s.discipline_id
    and sd.activity_type_id=new.activity_type_id
  where o.id=new.organization_id;
  if rule !~ '^start(-[0-9]{1,6}[dhm]){0,4}(/d)?$' then
    raise exception 'Ogiltig svarstid' using errcode='23514';
  end if;
  new.response_due_at:=new.starts_at;
  -- Calendar days use local wall time. Hours and minutes are elapsed time.
  for part in select regexp_matches(rule,'-([0-9]+)([dhm])','g') loop
    new.response_due_at:=case part[2]
      when 'd' then ((new.response_due_at at time zone zone)-make_interval(days=>part[1]::int)) at time zone zone
      when 'h' then new.response_due_at-make_interval(hours=>part[1]::int)
      else new.response_due_at-make_interval(mins=>part[1]::int) end;
  end loop;
  if right(rule,2)='/d' then
    new.response_due_at:=date_trunc('day',new.response_due_at at time zone zone) at time zone zone;
  end if;
  return new;
end $$;
revoke all on function private.default_activity_deadline() from public,anon,authenticated;
create trigger activities_default_deadline before insert on public.activities
for each row execute function private.default_activity_deadline();

-- Avoid a migration-time rewrite or notification of old activities.
alter table public.activities add constraint activities_deadline_required
  check (response_due_at is not null and (invitation_send_at is null or invitation_send_at < response_due_at)) not valid;

-- The guest-place migration extends this lookup for a replacement only.
create function private.invitation_deadline(activity_id uuid, person_id uuid)
returns timestamptz language sql stable security definer set search_path='' as $$
  select a.response_due_at from public.activities a where a.id=$1;
$$;
revoke all on function private.invitation_deadline(uuid,uuid) from public,anon,authenticated,service_role;

-- Called immediately before transport, including each retry. A grouped message
-- is safe to deliver only while every selected child can still respond.
create function public.notification_invitation_deadline(target_outbox_id uuid)
returns timestamptz language sql stable security definer set search_path='' as $$
  select case when count(*)=count(i.id) and count(*)=count(d.due)
                     and bool_and(d.due<=a.starts_at and d.due>statement_timestamp())
                     and bool_and(p.user_id is not distinct from n.user_id or exists (
                       select from public.person_guardians g where g.person_id=i.person_id and g.guardian_user_id=n.user_id
                     )) then min(d.due) end
  from public.notification_outbox n
  join public.activities a on a.id=(n.payload->>'activityId')::uuid and a.organization_id=n.organization_id
  cross join lateral jsonb_array_elements_text(n.payload->'personIds') person(id)
  left join public.invitations i on i.activity_id=a.id and i.person_id=person.id::uuid
  left join public.people p on p.id=i.person_id and p.organization_id=n.organization_id
  cross join lateral (select private.invitation_deadline(a.id,i.person_id) as due) d
  where n.id=target_outbox_id and n.status='processing' and a.status='published'
    and n.type in ('activity_invitation','invitation_reminder');
$$;
revoke all on function public.notification_invitation_deadline(uuid) from public,anon,authenticated;
grant execute on function public.notification_invitation_deadline(uuid) to service_role;

-- Shared transaction for the existing editor's invitation-free creation path.
create or replace function public.create_team_activities(target_team_id uuid, activity_type uuid, fields jsonb,
  occurrences jsonb, recurrence jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare team public.teams; series uuid; created jsonb;
begin
  select * into team from public.teams where id=target_team_id;
  if auth.uid() is null or team.id is null or not coalesce(public.has_team_permission(team.id,'activity.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  if occurrences is null or jsonb_typeof(occurrences)<>'array' or jsonb_array_length(occurrences) not between 1 and 100
    or (recurrence is null and jsonb_array_length(occurrences)<>1)
    then raise exception 'Ogiltiga tillfällen' using errcode='23514'; end if;
  if recurrence is not null then
    insert into public.activity_series(organization_id,team_id,activity_type_id,title,location,starts_on,ends_on,recurrence_rule,status,created_by)
      values(team.organization_id,team.id,activity_type,trim(fields->>'title'),coalesce(trim(fields->>'location'),''),
        (recurrence->>'startsOn')::date,(recurrence->>'endsOn')::date,recurrence->'rule','published',auth.uid())
      returning id into series;
  end if;
  with inserted as (
    insert into public.activities(organization_id,team_id,activity_type_id,series_id,title,description_markdown,
      location,starts_at,ends_at,gathering_at,response_due_at,created_by)
    select team.organization_id,team.id,activity_type,series,trim(fields->>'title'),coalesce(trim(fields->>'description'),''),
      coalesce(trim(fields->>'location'),''),(o->>'startsAt')::timestamptz,(o->>'endsAt')::timestamptz,
      (o->>'gatheringAt')::timestamptz,(o->>'responseDueAt')::timestamptz,auth.uid() from jsonb_array_elements(occurrences) o
    returning id,organization_id,team_id,title,gathering_at,starts_at,ends_at,location,series_id,status,
      invitation_send_at,response_due_at,reminder_send_at
  ) select jsonb_agg(to_jsonb(i) order by i.starts_at,i.id) into created from inserted i;
  return jsonb_build_object('seriesId',series,'activities',created);
end $$;
revoke all on function public.create_team_activities(uuid,uuid,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.create_team_activities(uuid,uuid,jsonb,jsonb,jsonb) to authenticated;

-- The editor and approved occurrence changes preserve invitation schedules and
-- write the same series exception while holding the target row lock.
create or replace function public.edit_team_activity(target_team_id uuid,target_activity_id uuid,changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.activities; edited jsonb;
begin
  if auth.uid() is null or not coalesce(public.has_team_permission(target_team_id,'activity.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  select * into a from public.activities where id=target_activity_id and team_id=target_team_id for update;
  if a.id is null or not coalesce(public.has_team_permission(a.team_id,'activity.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  if a.source_kind='imported' or a.status='cancelled' then raise exception 'Aktiviteten är låst' using errcode='55000'; end if;
  with updated as (
    update public.activities set title=trim(changes->>'title'),description_markdown=coalesce(trim(changes->>'description'),''),
      location=coalesce(trim(changes->>'location'),''),starts_at=(changes->>'startsAt')::timestamptz,
      ends_at=(changes->>'endsAt')::timestamptz,gathering_at=(changes->>'gatheringAt')::timestamptz,
      response_due_at=coalesce((changes->>'responseDueAt')::timestamptz,a.response_due_at),
      activity_type_id=coalesce((changes->>'activityTypeId')::uuid,a.activity_type_id),series_exception=true
    where id=a.id returning id,organization_id,team_id,title,gathering_at,starts_at,ends_at,location,series_id,status,response_due_at
  ) select to_jsonb(u) into strict edited from updated u;
  return edited;
end $$;
revoke all on function public.edit_team_activity(uuid,uuid,jsonb) from public,anon;
grant execute on function public.edit_team_activity(uuid,uuid,jsonb) to authenticated;

-- Extend existing audited audience selection and messaging functions at the
-- exact decision points. Abort on unexpected definitions instead of dropping
-- existing access guards, historical delivery snapshots or audience scope.
do $$
declare
  edit record;
  definition text;
begin
  for edit in select * from (values
    ('private.require_invitation_permission_for_activity_fields()',
      'or new.response_due_at is not null', ''),
    ('private.require_invitation_permission_for_activity_fields()',
      'or new.response_due_at is distinct from old.response_due_at',
      'or (new.response_due_at is distinct from old.response_due_at and
        (old.invitation_send_at is not null or exists(select from public.invitations i where i.activity_id=old.id)))'),
    ('private.materialize_due_activity_invitations(integer)',
      'and activity.invitation_send_at <= now()',
      'and activity.invitation_send_at <= now() and activity.response_due_at > clock_timestamp()'),
    ('public.queue_due_activity_invitations(integer)',
      'and a.invitation_send_at <= now()',
      'and a.invitation_send_at <= now() and a.response_due_at > clock_timestamp()'),
    ('public.queue_due_activity_reminders(integer)',
      '(a.response_due_at is null or a.response_due_at>now())',
      'a.response_due_at>clock_timestamp()')
  ) as patches(signature,original,replacement)
  loop
    definition:=pg_get_functiondef(edit.signature::regprocedure);
    if strpos(definition,edit.original)=0 then raise exception 'Unexpected definition of %',edit.signature; end if;
    execute replace(definition,edit.original,edit.replacement);
  end loop;
end $$;

do $$
declare
  fn regprocedure;
  definition text;
  updated text;
begin
  foreach fn in array array['public.queue_activity_invitation(uuid)'::regprocedure,
    'public.queue_activity_invitation(uuid,uuid[])'::regprocedure,
    'public.queue_activity_reminder(uuid)'::regprocedure] loop
    definition:=pg_get_functiondef(fn);
    updated:=replace(definition,'where invitation.activity_id = target_activity_id',
      'where invitation.activity_id = target_activity_id
      and private.invitation_deadline(invitation.activity_id,invitation.person_id)>clock_timestamp()
      and private.invitation_deadline(invitation.activity_id,invitation.person_id)<=target_activity.starts_at');
    if updated=definition then raise exception 'Unexpected invitation selection in %',fn; end if;
    execute updated;
  end loop;

  foreach fn in array array['messaging.snapshot_telegram_invitations()'::regprocedure,
    'messaging.snapshot_whatsapp_invitations()'::regprocedure] loop
    definition:=pg_get_functiondef(fn);
    updated:=replace(definition,'a.response_due_at','private.invitation_deadline(a.id,i.person_id)');
    if updated=definition then raise exception 'Unexpected snapshot in %',fn; end if;
    execute updated;
  end loop;

  foreach fn in array array['messaging.respond_telegram(text,text,timestamptz,uuid,text)'::regprocedure,
    'messaging.respond_whatsapp(text,text,timestamptz,uuid,text)'::regprocedure] loop
    definition:=pg_get_functiondef(fn);
    updated:=replace(definition,'activity.response_due_at<=clock_timestamp()',
      'not coalesce(private.invitation_deadline(activity.id,invitation.person_id)>clock_timestamp(),false)');
    if updated=definition then raise exception 'Unexpected response guard in %',fn; end if;
    execute updated;
  end loop;
end $$;
