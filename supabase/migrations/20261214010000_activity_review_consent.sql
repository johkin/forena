create or replace function private.approved_activity_plan(namespace text,review_id uuid)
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
    or consent->>'consentVersion' is distinct from '3' or consent->'teamId' is distinct from 'null'::jsonb
    or not coalesce(consent->'activityPermissions' @> '["user.write"]',false)
    or not coalesce('user.write'=any(string_to_array(consent->>'scope',' ')),false)
    then raise exception 'Samtycke saknas' using errcode='42501'; end if;
  return approval.payload;
end $$;
