-- A guest may already have an immediate invitation when the host queues
-- siblings. Apply the existing retry/deduplication predicate per child BEFORE
-- grouping the family. Preserve the retry policy of each enqueue operation.
do $$
declare
  fn regprocedure;
  definition text;
  predicate text;
  source_alias text;
  start_at integer;
  end_at integer;
begin
  foreach fn in array array['public.queue_activity_invitation(uuid)'::regprocedure,
    'public.queue_activity_invitation(uuid,uuid[])'::regprocedure,
    'public.queue_due_activity_invitations(integer)'::regprocedure] loop
    definition:=pg_get_functiondef(fn);
    source_alias:=case when fn='public.queue_due_activity_invitations(integer)'::regprocedure then 'r' else 'recipient' end;
    start_at:=strpos(definition,'    where not exists (');
    end_at:=strpos(definition,'    returning id');
    predicate:=substring(definition from start_at for end_at-start_at);
    if start_at=0 or strpos(predicate,'existing.user_id = '||source_alias||'.user_id')=0
        or strpos(definition,E'    from recipients\n    group by')=0 then
      raise exception 'Unexpected invitation recipient query in %',fn;
    end if;
    definition:=replace(definition,predicate,'');
    predicate:=replace(predicate,'where existing.user_id = ',
      'where existing.payload->''personIds'' ? '||source_alias||'.person_id::text and existing.user_id = ');
    if source_alias='r' then
      predicate:=predicate||'    and private.invitation_deadline(r.activity_id,r.person_id)>clock_timestamp()'||chr(10);
    end if;
    execute replace(definition,E'    from recipients\n    group by',
      '    from recipients '||source_alias||chr(10)||predicate||'    group by');
  end loop;
end $$;

-- Removing one child's reservation before delivery must not invalidate a
-- sibling's pending message when the worker checks all response deadlines.
create function private.remove_released_recipient()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.notification_outbox n
    set payload=jsonb_set(n.payload,'{personIds}',(n.payload->'personIds')-new.person_id::text),
        status=case when jsonb_array_length(n.payload->'personIds')=1 then 'cancelled' else n.status end
    where n.type in ('activity_invitation','invitation_reminder') and n.status in ('pending','failed')
      and n.payload->>'activityId'=new.activity_id::text and n.payload->'personIds' ? new.person_id::text;
  return new;
end $$;
revoke all on function private.remove_released_recipient() from public,anon,authenticated;
create trigger remove_released_recipient after update of released on private.place_reservations
  for each row when (old.released is null and new.released is not null)
  execute function private.remove_released_recipient();
