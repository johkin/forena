-- An activity may be offered again. Never let a stale confirmation or a
-- replayed withdrawal address a new offer for the same activity.
alter table private.place_offers add column offer_id uuid;
update private.place_offers set offer_id=activity_id;
alter table private.place_offers
  alter column offer_id set not null,
  alter column offer_id set default gen_random_uuid(),
  add unique (offer_id);

-- Only live reservations belong to an allocation. Prior declines, expired
-- invitations and unsent jobs retain their deadline, response lock and history.
alter table private.place_reservations
  drop constraint place_reservations_activity_id_team_id_fkey,
  add foreign key (activity_id) references public.activities on delete cascade,
  add foreign key (team_id) references public.teams on delete cascade,
  add column active_team_id uuid generated always as (case when released is null then team_id end) stored,
  add column guest_invitation_id uuid references public.invitations on delete set null;
alter table private.place_reservations add foreign key (activity_id,active_team_id)
  references private.place_teams(activity_id,team_id) on delete cascade;

-- Before ownership was recorded the scheduler could have invited a dual
-- member independently. Preserve those invitations in ambiguous cases.
update private.place_reservations r set guest_invitation_id=i.id
from public.invitations i join public.activities a on a.id=i.activity_id
where r.activity_id=i.activity_id and r.person_id=i.person_id and r.released is null
  and r.invited_at=i.created_at and i.activity_role='participant' and i.duty_type_id is null
  and not exists(select from public.memberships m where m.team_id=a.team_id
    and m.person_id=i.person_id and r.invited_at::date between m.starts_on and coalesce(m.ends_on,'infinity'));

-- Record only the invitations actually inserted by send_places. A host
-- invitation that won ON CONFLICT must survive a later withdrawal.
do $$
declare
  fn regprocedure;
  definition text;
  replacement text;
  patch record;
begin
  for patch in select * from (values
    ('private.send_places(public.activities,boolean)',
      'set invited_at=now()',
      'set invited_at=now(), guest_invitation_id=(
        select i.id from public.invitations i where i.activity_id=a.id
          and i.person_id=r.person_id and r.person_id=any(added))'),
    ('public.read_activity_places(uuid)',
      'select private.place_details(a,target_team_id,o.capacity,players)',
      $edit$select private.place_details(a,target_team_id,o.capacity,players)||jsonb_build_object('id',o.offer_id)$edit$),
    ('public.apply_activity_place_review(text,uuid)',
      $edit$command->>'op' in ('policy', 'offer', 'confirm')$edit$,
      $edit$command->>'op' in ('policy', 'offer', 'confirm', 'withdraw')$edit$),
    ('public.apply_activity_place_review(text,uuid)',
      $edit$if command->>'op' = 'confirm' and not exists$edit$,
      $edit$if command->>'op' in ('confirm', 'withdraw') and not exists$edit$)
  ) as patches(signature,original,updated)
  loop
    fn:=patch.signature::regprocedure;
    definition:=pg_get_functiondef(fn);
    replacement:=replace(definition,patch.original,patch.updated);
    if definition=replacement then raise exception 'Unexpected definition of %',fn; end if;
    execute replacement;
  end loop;
end $$;

-- Existing release handling removes one person from a grouped family job.
-- Share it with the host's withdrawal, which is not a player decline.
create function private.prune_place_recipient(activity uuid, person uuid)
returns void language sql set search_path='' as $$
  update public.notification_outbox n
    set payload=jsonb_set(n.payload,'{personIds}',(n.payload->'personIds')-person::text),
        -- A worker may already hold the original list. Invalidate its claim
        -- and let it pick up the surviving siblings on the next run.
        status=case when jsonb_array_length(n.payload->'personIds')=1 then 'cancelled'
                    when n.status='processing' then 'pending' else n.status end,
        attempts=case when n.status='processing' then greatest(0,n.attempts-1) else n.attempts end
    where n.type in ('activity_invitation','invitation_reminder') and n.status in ('pending','failed','processing')
      and n.payload->>'activityId'=activity::text and n.payload->'personIds' ? person::text
$$;
revoke all on function private.prune_place_recipient(uuid,uuid) from public,anon,authenticated;

create or replace function private.remove_released_recipient()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform private.prune_place_recipient(new.activity_id,new.person_id);
  return new;
end $$;

create function private.notify_place_cancellation(a public.activities, offer uuid, guests uuid[])
returns void language sql set search_path='' as $$
  with recipients as (
    select p.user_id from public.people p where p.organization_id=a.organization_id and p.id=any(guests)
    union
    select g.guardian_user_id from public.person_guardians g
      where g.organization_id=a.organization_id and g.person_id=any(guests)
  )
  insert into public.notification_outbox(organization_id,user_id,type,payload,message)
  select org.id,r.user_id,'rotation_update',
    jsonb_build_object('eventKey','withdraw:'||offer,'reason','offer_withdrawn'),
    jsonb_build_object('subject','Gästplats avbokad',
      'text',format('%s har dragit tillbaka erbjudandet för %s den %s. Gästplatsen är avbokad.',
        t.name,a.title,to_char(a.starts_at at time zone org.time_zone,'YYYY-MM-DD "kl." HH24:MI')),
      'url','/','tag','withdraw:'||offer)
  from recipients r join public.organization_members m on m.user_id=r.user_id and m.organization_id=a.organization_id
  join public.organizations org on org.id=m.organization_id
  join public.teams t on t.id=a.team_id and t.organization_id=org.id
  on conflict do nothing
$$;
revoke all on function private.notify_place_cancellation(public.activities,uuid,uuid[]) from public,anon,authenticated;

create function private.withdraw_place_offer(team uuid, org uuid, command jsonb)
returns void language plpgsql set search_path='' as $$
declare
  offer uuid:=(command->>'offerId')::uuid;
  a public.activities;
  reviewed uuid[];
  guests uuid[];
  cancelled record;
begin
  select activity.* into a from public.activities activity
    join private.place_offers o on o.activity_id=activity.id and o.host_id=activity.team_id
    where o.offer_id=offer and activity.organization_id=org and activity.team_id=team
      and activity.status='published' for update of activity,o;
  if not found or a.starts_at<=clock_timestamp() then
    raise exception 'Erbjudandet är inte längre tillgängligt.';
  end if;

  -- Block concurrent responses as well as new assignments. Re-read after
  -- acquiring the locks, before cancelling anyone or notifying a family.
  perform 1 from public.invitations i join private.place_reservations r using(activity_id,person_id)
    where i.activity_id=a.id and r.released is null order by i.id for update of i;
  perform private.expire_places(a.id);
  guests:=array(select person_id from private.live_places where activity_id=a.id order by person_id);
  if jsonb_typeof(command->'personIds') is distinct from 'array' then
    raise exception 'Bekräfta vilka gäster som ska avbokas.';
  end if;
  reviewed:=array(select value::uuid from jsonb_array_elements_text(command->'personIds') order by 1);
  if guests is distinct from reviewed then
    raise exception 'Gästlistan har ändrats. Uppdatera platserna och granska listan igen.';
  end if;

  -- Remove these reservations first. The invitation delete trigger must
  -- neither offer a replacement nor count a host cancellation as a decline.
  for cancelled in
    delete from private.place_reservations where activity_id=a.id and person_id=any(guests)
    returning person_id,guest_invitation_id
  loop
    if cancelled.guest_invitation_id is not null then
      perform private.prune_place_recipient(a.id,cancelled.person_id);
      delete from public.invitations where id=cancelled.guest_invitation_id and activity_id=a.id
        and person_id=cancelled.person_id;
    end if;
  end loop;
  delete from private.place_offers where offer_id=offer;
  update public.notification_outbox set status='cancelled'
    where type='rotation_update' and message->>'tag'='places:'||a.id and status in ('pending','failed','processing');
  if cardinality(guests)>0 then
    perform private.notify_place_cancellation(a,offer,guests);
  end if;
  insert into public.audit_log(organization_id,actor_user_id,action,entity_type,entity_id,details)
    values(org,auth.uid(),'activity_places.withdraw','team',team::text,
      jsonb_build_object('activityId',a.id,'offerId',offer,'cancelled',cardinality(guests)));
end $$;
revoke all on function private.withdraw_place_offer(uuid,uuid,jsonb) from public,anon,authenticated;

-- Keep the existing command handler private. Resolve and lock public offer
-- IDs in activity order so batch confirmations and MCP acquire the same locks.
alter function public.command_activity_places(uuid,jsonb) set schema private;
revoke all on function private.command_activity_places(uuid,jsonb) from public,anon,authenticated;

create function public.command_activity_places(target_team_id uuid, command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  org uuid:=private.place_organization(target_team_id);
  item record;
  assignments jsonb:='[]';
begin
  if command->>'op'='withdraw' then
    perform private.withdraw_place_offer(target_team_id,org,command);
    return jsonb_build_object('ok',true);
  end if;
  if command->>'op'='confirm' then
    for item in
      select x.value,o.activity_id,o.offer_id from jsonb_array_elements(command->'assignments') x
        left join private.place_offers o on o.offer_id=(x.value->>'offerId')::uuid
      order by o.activity_id
    loop
      perform 1 from public.activities a join private.place_offers o on o.activity_id=a.id
        join private.place_teams t on t.activity_id=a.id
        where a.id=item.activity_id and a.organization_id=org and o.offer_id=item.offer_id
          and t.team_id=target_team_id for update of a,o;
      if not found then raise exception 'Erbjudandet är inte längre tillgängligt.'; end if;
      assignments:=assignments||jsonb_build_array(jsonb_set(item.value,'{offerId}',to_jsonb(item.activity_id)));
    end loop;
    command:=jsonb_set(command,'{assignments}',assignments);
  end if;
  return private.command_activity_places(target_team_id,command);
end $$;
revoke all on function public.command_activity_places(uuid,jsonb) from public,anon;
grant execute on function public.command_activity_places(uuid,jsonb) to authenticated;
