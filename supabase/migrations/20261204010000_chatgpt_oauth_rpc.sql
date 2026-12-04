-- Keep the existing records, admission counters, indexes, RLS and cleanup job.
alter role forena_mcp_oauth nologin password null;

create function public.mcp_oauth_store(
  namespace text, operation text, record_model text, record_key text,
  record_data jsonb default null, lifetime integer default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  result jsonb;
  grant_key text;
begin
  if namespace is null or namespace !~ '^[0-9a-f]{64}$'
     or record_key is null or length(record_key) not between 1 and 512 then
    raise exception 'Invalid OAuth record key' using errcode = '22023';
  end if;

  if operation = 'admit' then
    if record_key !~ '^[0-9a-f]{64}$' or record_model is null
       or record_model not in ('registration','authorization') then
      raise exception 'Invalid admission request' using errcode = '22023';
    end if;
    return to_jsonb(mcp_private.admit(namespace || '/' || record_key, record_model));
  end if;

  if record_model is null or record_model not in ('Client','Session','Interaction','Grant',
      'AuthorizationCode','AccessToken','RefreshToken','ChatGPTConsent') then
    raise exception 'Unknown OAuth record type' using errcode = '22023';
  end if;

  case operation
    when 'find', 'find_uid' then
      if operation = 'find_uid' and record_model not in ('Interaction','Session') then
        raise exception 'Invalid UID lookup' using errcode = '22023';
      end if;
      select r.payload into result from mcp_private.records r
      where r.environment = namespace and r.model = record_model
        and case when operation = 'find' then r.id = record_key
                 else r.payload->>'uid' = record_key end
        and r.expires_at > now() and not (r.payload ? 'revoked') limit 1;
      return result;

    when 'upsert' then
      if record_data is null or jsonb_typeof(record_data) <> 'object'
         or record_data ? 'revoked' or octet_length(record_data::text) > 131072 or lifetime is null
         or lifetime not between 1 and 2592000 then
        raise exception 'Invalid OAuth record' using errcode = '22023';
      end if;
      if record_model in ('AuthorizationCode','AccessToken','RefreshToken','ChatGPTConsent') then
        grant_key := record_data->>'grantId';
        -- Serialize issuance with family revocation. A successor cannot outlive
        -- the grant when rotation and revocation overlap on different instances.
        perform 1 from mcp_private.records r where r.environment = namespace
          and r.model = 'Grant' and r.id = grant_key and r.expires_at > now()
          and not (r.payload ? 'revoked') for share;
        if not found then raise exception 'Grant unavailable'; end if;
      end if;
      insert into mcp_private.records as r (environment, model, id, payload, expires_at)
        values (namespace, record_model, record_key, record_data, now() + make_interval(secs => lifetime))
        on conflict (environment, model, id) do update
          set payload = excluded.payload, expires_at = excluded.expires_at
          where record_model not in ('RefreshToken','AuthorizationCode') and not (r.payload ? 'revoked');
      if not found then raise exception 'Token already issued'; end if;

    when 'consume' then
      if record_model not in ('RefreshToken','AuthorizationCode') then
        raise exception 'Invalid consumption request' using errcode = '22023';
      end if;
      update mcp_private.records r set payload = r.payload ||
        jsonb_build_object('consumed',floor(extract(epoch from now()))::bigint)
        where r.environment = namespace and r.model = record_model and r.id = record_key
          and r.expires_at > now() and not (r.payload ? 'consumed');
      return to_jsonb(found);

    when 'destroy', 'revoke' then
      if operation = 'destroy' and record_model <> 'Grant' then
        delete from mcp_private.records r where r.environment = namespace
          and r.model = record_model and r.id = record_key;
      else
        if operation = 'revoke' and record_model not in ('AuthorizationCode','AccessToken','RefreshToken') then
          raise exception 'Invalid revocation request' using errcode = '22023';
        end if;
        -- Keep a tombstone until the grant's original expiry. A stale save
        -- racing with revocation cannot recreate the grant or any successor.
        update mcp_private.records r set payload = '{"revoked":true}'
          where r.environment = namespace and r.model = 'Grant' and r.id = record_key;
        delete from mcp_private.records r where r.environment = namespace and r.payload->>'grantId' = record_key;
      end if;

    else raise exception 'Unknown OAuth operation' using errcode = '22023';
  end case;
  return 'true'::jsonb;
end;
$$;

revoke all on function public.mcp_oauth_store(text,text,text,text,jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.mcp_oauth_store(text,text,text,text,jsonb,integer) to service_role;

-- The definer only has the private adapter's rights. Ownership transfer needs
-- CREATE on the containing schema and SET ROLE during this migration.
grant create on schema public to forena_mcp_oauth;
do $$
declare
  previous_grant pg_catalog.pg_auth_members%rowtype;
begin
  if pg_has_role(current_user,'forena_mcp_oauth','SET') then
    alter function public.mcp_oauth_store(text,text,text,text,jsonb,integer) owner to forena_mcp_oauth;
  else
    select * into previous_grant from pg_catalog.pg_auth_members where roleid = 'forena_mcp_oauth'::regrole
      and member = current_user::regrole and grantor = current_user::regrole;
    execute format('grant forena_mcp_oauth to %I with set true',current_user);
    alter function public.mcp_oauth_store(text,text,text,text,jsonb,integer) owner to forena_mcp_oauth;
    if previous_grant.roleid is null then
      execute format('revoke forena_mcp_oauth from %I granted by %I',current_user,current_user);
    else
      execute format('grant forena_mcp_oauth to %I with set false',current_user);
    end if;
  end if;
end;
$$;
revoke create on schema public from forena_mcp_oauth;
