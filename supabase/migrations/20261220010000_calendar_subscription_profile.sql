create function public.has_calendar_subscription() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.calendar_subscriptions where user_id = auth.uid()
  );
$$;
revoke all on function public.has_calendar_subscription() from public, anon, service_role;
grant execute on function public.has_calendar_subscription() to authenticated;

-- A stale profile tab must never replace a link issued since the status check.
create function public.create_calendar_subscription(token_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if not private.calendar_account_active(owner_id) then
    raise exception 'Verified account required' using errcode = '42501';
  end if;

  insert into private.calendar_subscriptions (user_id, token_hash)
  values (owner_id, token_hash)
  on conflict (user_id) do nothing;
  return found;
end;
$$;
revoke all on function public.create_calendar_subscription(text) from public, anon, service_role;
grant execute on function public.create_calendar_subscription(text) to authenticated;
