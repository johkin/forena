-- Only the existing browser approval handler can authorize an exact command.
-- The same grant lock serializes retries and revocation as for activity edits.
create function public.apply_activity_place_review(namespace text, review_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  approval jsonb := private.approved_activity_plan(namespace, review_id);
  plan jsonb := approval->'plan';
  team uuid := (plan->>'teamId')::uuid;
  command jsonb := plan->'command';
  result jsonb;
  occurrence jsonb;
  activity public.activities;
begin
  if plan->>'action' is distinct from 'places'
     or not coalesce(command->>'op' in ('policy', 'offer', 'confirm'), false)
     or not coalesce(public.has_team_permission(team, 'team.view'), false)
     or not coalesce(public.has_team_permission(team, 'invitation.manage'), false)
    then raise exception 'Åtkomst saknas' using errcode = '42501'; end if;

  -- Names and RSVP-derived conflicts in a selection require separate consent.
  if command->>'op' = 'confirm' and not exists (
    select from mcp_private.records
    where environment = namespace and model = 'ChatGPTConsent' and id = approval->>'grantId'
      and 'rsvp.invitees' = any(string_to_array(payload->>'scope', ' '))
  ) then raise exception 'Samtycke saknas' using errcode = '42501'; end if;
  if approval ? 'result' then return approval->'result'; end if;

  -- Keep the approved schedule stable across the gap between the browser's
  -- last read and the actual reservation. Lock in the domain command's order.
  for occurrence in select value from jsonb_array_elements(plan->'occurrences') order by (value->>'id')::uuid
  loop
    select * into activity from public.activities where id=(occurrence->>'id')::uuid for update;
    if not found or activity.title is distinct from occurrence->>'title'
      or activity.starts_at is distinct from (occurrence->>'startsAt')::timestamptz
      or activity.ends_at is distinct from (occurrence->>'endsAt')::timestamptz
      or activity.response_due_at is distinct from coalesce(occurrence->>'ordinaryDeadline',occurrence->>'responseDueAt')::timestamptz
      or activity.invitation_send_at is distinct from (occurrence->>'invitationSendAt')::timestamptz
      or (command->>'op'='confirm' and (occurrence->>'sendAt' is not null) is distinct from
        coalesce(activity.invitation_send_at>clock_timestamp() and activity.invitation_materialized_at is null,false))
      then raise exception 'Aktivitetens tider eller utskick har ändrats' using errcode='40001'; end if;
  end loop;

  -- Reuse the web command's authorization, subgroup, availability, dispatch
  -- and deadline checks. The receipt commits or rolls back with those writes.
  result := public.command_activity_places(team, command);
  update mcp_private.records set payload = payload || jsonb_build_object('result', result)
    where environment = namespace and model = 'ActivityApproval'
      and id = review_id::text and expires_at > clock_timestamp();
  if not found then raise exception 'Godkännandet har gått ut' using errcode = '40001'; end if;
  return result;
end $$;
revoke all on function public.apply_activity_place_review(text, uuid) from public, anon;
grant execute on function public.apply_activity_place_review(text, uuid) to authenticated;

create or replace function public.activity_review_receipt(namespace text, review_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  receipt jsonb;
  team uuid;
begin
  select payload into receipt from mcp_private.records
    where environment = namespace and model = 'ActivityApproval' and id = review_id::text
      and expires_at > now() and payload->>'userId' = auth.uid()::text;
  if receipt is null then return null; end if;
  team := (receipt->'plan'->>'teamId')::uuid;
  if receipt->'plan'->>'action' = 'places' then
    if public.has_team_permission(team, 'team.view') and public.has_team_permission(team, 'invitation.manage')
      then return receipt->'result'; end if;
  elsif public.has_team_permission(team, 'activity.manage') then
    return receipt->'result';
  end if;
  return null;
end $$;
