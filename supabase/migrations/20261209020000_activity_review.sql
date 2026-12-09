-- Shared transaction for the existing editor's invitation-free creation path.
create function public.create_team_activities(target_team_id uuid, activity_type uuid, fields jsonb,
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
      location,starts_at,ends_at,gathering_at,created_by)
    select team.organization_id,team.id,activity_type,series,trim(fields->>'title'),coalesce(trim(fields->>'description'),''),
      coalesce(trim(fields->>'location'),''),(o->>'startsAt')::timestamptz,(o->>'endsAt')::timestamptz,
      (o->>'gatheringAt')::timestamptz,auth.uid() from jsonb_array_elements(occurrences) o
    returning id,organization_id,team_id,title,gathering_at,starts_at,ends_at,location,series_id,status,
      invitation_send_at,response_due_at,reminder_send_at
  ) select jsonb_agg(to_jsonb(i) order by i.starts_at,i.id) into created from inserted i;
  return jsonb_build_object('seriesId',series,'activities',created);
end $$;
revoke all on function public.create_team_activities(uuid,uuid,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.create_team_activities(uuid,uuid,jsonb,jsonb,jsonb) to authenticated;

-- The editor and approved occurrence changes preserve invitation schedules and
-- write the same series exception while holding the target row lock.
create function public.edit_team_activity(target_team_id uuid,target_activity_id uuid,changes jsonb)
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
      activity_type_id=coalesce((changes->>'activityTypeId')::uuid,a.activity_type_id),series_exception=true
    where id=a.id returning id,organization_id,team_id,title,gathering_at,starts_at,ends_at,location,series_id,status
  ) select to_jsonb(u) into strict edited from updated u;
  return edited;
end $$;
revoke all on function public.edit_team_activity(uuid,uuid,jsonb) from public,anon;
grant execute on function public.edit_team_activity(uuid,uuid,jsonb) to authenticated;

-- Only the authenticated browser approval handler can deposit an exact plan.
-- The normal user's RLS session consumes it. The MCP bearer never receives a
-- browser session, approval capability or an operation accepting commit=true.
create function public.authorize_activity_review(namespace text,review_id uuid,details jsonb,expires timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
  if expires<=clock_timestamp() or expires>clock_timestamp()+interval '30 minutes' or namespace!~'^[0-9a-f]{64}$'
    then raise exception 'Förslaget har gått ut'; end if;
  insert into mcp_private.records(environment,model,id,payload,expires_at)
    values(namespace,'ActivityApproval',review_id::text,details,expires)
    on conflict(environment,model,id) do nothing;
end $$;
revoke all on function public.authorize_activity_review(text,uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.authorize_activity_review(text,uuid,jsonb,timestamptz) to service_role;

-- Called in the same transaction as the domain mutation. No caller receives
-- token material. Row locks serialize replay, grant revocation and consent.
create function private.approved_activity_plan(namespace text,review_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare approval mcp_private.records; consent jsonb;
begin
  select * into approval from mcp_private.records where environment=namespace and model='ActivityApproval'
    and id=review_id::text and expires_at>clock_timestamp() for update;
  if approval.id is null or auth.uid() is null or approval.payload->>'userId' is distinct from auth.uid()::text
    then raise exception 'Godkännande saknas' using errcode='42501'; end if;
  perform 1 from mcp_private.records where environment=namespace and model='Grant' and id=approval.payload->>'grantId'
    and not(payload ? 'revoked') and expires_at>clock_timestamp() for share;
  if not found then raise exception 'Samtycke saknas' using errcode='42501'; end if;
  select payload into consent from mcp_private.records where environment=namespace and model='ChatGPTConsent'
    and id=approval.payload->>'grantId' and expires_at>clock_timestamp() for share;
  if consent is null or consent->>'userId' is distinct from auth.uid()::text
    or consent->>'clientId' is distinct from approval.payload->>'clientId'
    or consent->>'resource' is distinct from approval.payload->>'resource'
    or consent->>'consentVersion' is distinct from '2' or consent->'teamId' is distinct from 'null'::jsonb
    or not coalesce(consent->'activityPermissions' @> '["activities.manage"]',false)
    or not coalesce('activities.manage'=any(string_to_array(consent->>'scope',' ')),false)
    then raise exception 'Samtycke saknas' using errcode='42501'; end if;
  return approval.payload;
end $$;
revoke all on function private.approved_activity_plan(text,uuid) from public,anon,authenticated;

-- Check associated data under the same activity lock as the mutation. Never
-- implicitly delete attendance, discard invitations, or trigger duty notices.
create function public.activity_review_effects(target_team_id uuid,activity_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare effects jsonb;
begin
  if auth.uid() is null or not coalesce(public.has_team_permission(target_team_id,'activity.manage'),false)
    or cardinality(activity_ids) not between 1 and 100 then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  select jsonb_agg(jsonb_build_object('id',a.id,'canDelete',public.activity_deletion_options(a.id),
    'hasInvitations',exists(select from public.invitations i where i.activity_id=a.id),
    'hasAttendance',exists(select from public.activity_attendance_reports r where r.activity_id=a.id),
    'hasDuties',exists(select from public.activity_duties d where d.activity_id=a.id)) order by a.id)
    into effects from public.activities a where a.id=any(activity_ids) and a.team_id=target_team_id;
  if jsonb_array_length(effects) is distinct from cardinality(activity_ids) then raise exception 'Ogiltigt urval'; end if;
  return effects;
end $$;
revoke all on function public.activity_review_effects(uuid,uuid[]) from public,anon;
grant execute on function public.activity_review_effects(uuid,uuid[]) to authenticated;

create function public.apply_activity_review(namespace text,review_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare approval jsonb:=private.approved_activity_plan(namespace,review_id); plan jsonb:=approval->'plan';
  team uuid:=(plan->>'teamId')::uuid; target uuid:=(plan->>'activityId')::uuid; a public.activities;
  changes jsonb:=plan->'fields'; ids uuid[]; result jsonb; effects jsonb; current_zone text; expected_deletions integer;
begin
  if not coalesce(public.has_team_permission(team,'team.view'),false)
    or not coalesce(public.has_team_permission(team,'activity.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  if approval ? 'result' then return approval->'result'; end if;
  select o.time_zone into current_zone from public.organizations o join public.teams t on t.organization_id=o.id
    where t.id=team for share of o,t;
  if current_zone is distinct from plan->>'timeZone' then raise exception 'Tidszonen har ändrats'; end if;
  if plan->>'action'='create' then
    result:=public.create_team_activities(team,(changes->>'activityTypeId')::uuid,changes,plan->'occurrences',nullif(plan->'recurrence','null'));
  else
    select array_agg((o->>'id')::uuid order by o->>'id') into ids from jsonb_array_elements(plan->'occurrences') o;
    -- Match the lock order of the existing series application functions.
    if plan->>'extent'='following' then
      perform 1 from public.activity_series where id=(plan->>'seriesId')::uuid for update;
    end if;
    perform 1 from public.activities where id=any(ids) and team_id=team order by id for update;
    select * into a from public.activities where id=target and team_id=team;
    if a.id is null or a.source_kind='imported' or a.status='cancelled' or a.updated_at is distinct from (plan->>'version')::timestamptz
      then raise exception 'Aktiviteten har ändrats' using errcode='40001'; end if;
    effects:=public.activity_review_effects(team,ids);
    if effects<>plan->'effects' or exists(select from jsonb_array_elements(effects) e where ((e->>'hasDuties')::boolean and
      (plan->>'action'='delete' or a.starts_at is distinct from (changes->>'startsAt')::timestamptz
        or a.ends_at is distinct from (changes->>'endsAt')::timestamptz))
      or (plan->>'action'='delete' and (e->>'canDelete')::boolean and ((e->>'hasInvitations')::boolean or (e->>'hasAttendance')::boolean)))
      then raise exception 'Underlaget kräver en ny granskning i Förena' using errcode='40001'; end if;
    if plan->>'extent'='following' then
      if plan->>'action'='update' then result:=public.edit_activity_series_from(target,changes,false,plan->>'seriesToken');
      elsif plan->>'action'='delete' then
        select count(*) into expected_deletions from jsonb_array_elements(effects) e where (e->>'canDelete')::boolean;
        result:=public.delete_activity_series_from(target,false,plan->>'seriesToken');
        if (result->>'deleted')::int<>expected_deletions then raise exception 'Borttagningens omfattning har ändrats' using errcode='40001'; end if;
      else raise exception 'Ogiltig åtgärd'; end if;
    elsif plan->>'action'='delete' then
      result:=to_jsonb(public.set_activity_disposition(target,case when (effects->0->>'canDelete')::boolean then 'delete' else 'cancel' end));
    elsif plan->>'action'='update' then
      perform public.edit_team_activity(team,target,changes);
      result:=jsonb_build_object('activityId',target);
    else raise exception 'Ogiltig åtgärd'; end if;
  end if;
  if not coalesce(public.has_team_permission(team,'activity.manage'),false) or not coalesce(public.has_team_permission(team,'team.view'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  update mcp_private.records set payload=payload||jsonb_build_object('result',result)
    where environment=namespace and model='ActivityApproval' and id=review_id::text and expires_at>clock_timestamp();
  if not found then raise exception 'Godkännandet har gått ut' using errcode='40001'; end if;
  return result;
end $$;
revoke all on function public.apply_activity_review(text,uuid) from public,anon;
grant execute on function public.apply_activity_review(text,uuid) to authenticated;

create function public.activity_review_receipt(namespace text,review_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare receipt jsonb;
begin
  select payload into receipt from mcp_private.records where environment=namespace and model='ActivityApproval'
    and id=review_id::text and expires_at>now() and payload->>'userId'=auth.uid()::text;
  if receipt is not null and coalesce(public.has_team_permission((receipt->'plan'->>'teamId')::uuid,'activity.manage'),false)
    then return receipt->'result'; end if;
  return null;
end $$;
revoke all on function public.activity_review_receipt(text,uuid) from public,anon;
grant execute on function public.activity_review_receipt(text,uuid) to authenticated;
