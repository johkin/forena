create function private.confirm_places(team uuid, org uuid, selection jsonb, group_id uuid)
returns void language plpgsql set search_path='' as $$
declare
  a public.activities;
  shared integer;
  quota integer;
  due timestamptz;
  players uuid[];
  scheduled boolean;
begin
  select * into a from public.activities where id=(selection->>'offerId')::uuid
    and organization_id=org and status='published' for update;
  select o.capacity,t.capacity into shared,quota from private.place_teams t
    join private.place_offers o using(activity_id)
    where o.activity_id=a.id and o.host_id=a.team_id and t.team_id=team;
  if not found or a.starts_at<=clock_timestamp() then
    raise exception 'Erbjudandet är inte längre tillgängligt.' using errcode='P0001';
  end if;
  players:=array(select value::uuid from jsonb_array_elements_text(selection->'personIds'));
  if cardinality(players)=0 or exists(
    select from unnest(players) player where not private.rotation_player(team,player)
      or (group_id is not null and not exists(
        select from public.team_group_members m join public.team_groups g on g.id=m.group_id
        where g.id=$4 and g.team_id=team and g.organization_id=org and m.person_id=player))
      or exists(select from public.invitations where activity_id=a.id and person_id=player)
      or exists(select from private.place_reservations where activity_id=a.id and person_id=player)
  ) then raise exception 'Kontrollera spelarnas lagtillhörighet, undergrupp och tidigare kallelser.' using errcode='P0001';
  end if;
  perform private.expire_places(a.id);
  if cardinality(players)+(select count(*) from private.live_places
      where activity_id=a.id and (shared is not null or team_id=team))>coalesce(shared,quota)
    then raise exception 'Det finns inte tillräckligt många lediga platser.' using errcode='P0001'; end if;

  due:=(selection->>'responseDueAt')::timestamptz;
  scheduled:=coalesce(a.invitation_send_at>clock_timestamp() and a.invitation_materialized_at is null,false);
  if a.response_due_at is null or (due is null)<>(a.response_due_at>clock_timestamp())
    or coalesce(due,a.response_due_at)>a.starts_at
    or coalesce(due,a.response_due_at)<=greatest(clock_timestamp(),a.invitation_send_at)
    then raise exception 'Kontrollera sista svarstid. Efter ordinarie svarstid behövs en egen tid för ersättaren.' using errcode='P0001';
  end if;
  insert into private.place_reservations(activity_id,team_id,person_id,replacement_due_at)
    select a.id,team,player,due from unnest(players) player;
  if not scheduled then
    perform private.send_places(a,true);
    if exists(select from private.place_reservations r where r.activity_id=a.id and r.person_id=any(players)
       and r.invited_at is null) then raise exception 'Svarstiden har gått ut.'; end if;
  end if;
end $$;
revoke all on function private.confirm_places(uuid,uuid,jsonb,uuid) from public,anon,authenticated;

create function public.command_activity_places(target_team_id uuid, command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  org uuid:=private.place_organization(target_team_id);
  policy jsonb:=command->'policy';
  shared integer;
  activity uuid;
  item jsonb;
begin
  case command->>'op'
  when 'policy' then
    if not exists(select from public.activity_types where id=(policy->>'typeId')::uuid and (organization_id=org or organization_id is null))
      then raise exception 'Välj en aktivitetstyp i föreningen.'; end if;
    insert into private.place_policies(team_id,type_id,mode,months,instructions)
      values(target_team_id,(policy->>'typeId')::uuid,policy->>'mode',(policy->>'months')::int,policy->>'text')
    on conflict(team_id,type_id) do update set mode=excluded.mode,months=excluded.months,instructions=excluded.instructions;
  when 'offer' then
    shared:=(command->>'capacity')::int;
    if coalesce(jsonb_array_length(command->'activityIds'),0)=0
      or coalesce(jsonb_array_length(command->'teams'),0)=0 or exists(
        select from jsonb_array_elements(command->'teams') t
        where ((t->>'capacity') is null)=(shared is null)
        or not exists(select from public.teams where id=(t->>'teamId')::uuid
          and id<>target_team_id and organization_id=org)
      ) then raise exception 'Välj andra lag i föreningen och kontrollera platsfördelningen.'; end if;
    for activity in select value::uuid from jsonb_array_elements_text(command->'activityIds') order by 1
    loop
      perform 1 from public.activities where id=activity and team_id=target_team_id and organization_id=org
        and starts_at>clock_timestamp() and status='published' for update;
      if not found then raise exception 'Välj en kommande publicerad aktivitet i ditt lag.'; end if;
      insert into private.place_offers values(activity,target_team_id,shared);
      insert into private.place_teams
        select activity,(t->>'teamId')::uuid,(t->>'capacity')::int from jsonb_array_elements(command->'teams') t;
    end loop;
  when 'confirm' then
    if coalesce(jsonb_array_length(command->'assignments'),0)=0 then raise exception 'Välj spelare.'; end if;
    for item in select value from jsonb_array_elements(command->'assignments') order by (value->>'offerId')::uuid
    loop
      perform private.confirm_places(target_team_id,org,item,(command->>'groupId')::uuid);
    end loop;
  else raise exception 'Okänd ändring.' using errcode='22023';
  end case;
  insert into public.audit_log(organization_id,actor_user_id,action,entity_type,entity_id,details)
    values(org,auth.uid(),'activity_places.'||(command->>'op'),'team',target_team_id::text,'{}');
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.command_activity_places(uuid,jsonb) from public,anon;
grant execute on function public.command_activity_places(uuid,jsonb) to authenticated;

create function public.my_activity_places()
returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(array(
    select jsonb_build_object('activityId',a.id,'personId',r.person_id,'invited',r.invited_at is not null,
      'released',l.activity_id is null,'responseDueAt',coalesce(r.replacement_due_at,a.response_due_at),'teamId',t.id,'teamName',t.name,'teamSlug',t.slug,'sectionId',t.section_id,'season',t.season,'organizationId',a.organization_id,
      'title',a.title,'startsAt',a.starts_at,'endsAt',a.ends_at,'location',coalesce(a.location,''),
      'invitationSendAt',a.invitation_send_at)
    from private.place_reservations r join public.activities a on a.id=r.activity_id
    left join private.live_places l on l.activity_id=r.activity_id and l.person_id=r.person_id
    join public.teams t on t.id=a.team_id
    where a.ends_at>now() and auth.uid() is not null and a.status='published'
      and (l.activity_id is not null or exists(select from public.invitations i
        where i.activity_id=a.id and i.person_id=r.person_id))
      and public.is_organization_member(a.organization_id) and private.rotation_family(r.person_id)
  ))
$$;
revoke all on function public.my_activity_places() from public,anon;
grant execute on function public.my_activity_places() to authenticated;
