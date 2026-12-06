-- Keep private invitation records behind an actor-checked aggregate.
create function administration.club_setup_status(requested_slug text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.has_platform_role(array['system_admin']) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  return (
    select jsonb_build_object(
      'club', jsonb_build_object('name', o.name, 'slug', o.slug),
      'firstSection', (select jsonb_build_object('name', s.name, 'slug', s.slug)
        from public.sections s where s.organization_id=o.id order by s.created_at, s.id limit 1),
      'hasAdmin', exists(select 1 from public.organization_members m
        where m.organization_id=o.id and m.role in ('admin','owner')),
      'invitationPending', exists(select 1 from administration.club_admin_invites i
        where i.organization_id=o.id and i.status='pending' and i.sent_at is not null and i.expires_at>now())
    ) from public.organizations o where o.slug=requested_slug
  );
end $$;

create function public.club_setup_status(requested_slug text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select administration.club_setup_status(requested_slug);
$$;
revoke all on function administration.club_setup_status(text), public.club_setup_status(text) from public, anon;
grant execute on function administration.club_setup_status(text), public.club_setup_status(text) to authenticated;
