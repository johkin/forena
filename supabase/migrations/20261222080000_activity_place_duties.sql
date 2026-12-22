-- Guests may still volunteer for a separate shift. Only exclude them from
-- distribution, both when ranking the candidates and when applying the batch.
-- Keep the existing authorization checks, activity lock and revision guards.
do $$
declare
  previous text;
  updated text;
begin
  previous := pg_get_functiondef('public.activity_duty_fairness(uuid,date)'::regprocedure);
  updated := replace(previous, 'where private.duty_person_eligible(a.id,p.id);',
    'where private.duty_person_eligible(a.id,p.id)
       and not exists (select from private.place_reservations r where r.activity_id=a.id and r.person_id=p.id);');
  if updated = previous then raise exception 'Unexpected duty candidate query'; end if;
  execute updated;

  previous := pg_get_functiondef('public.command_activity_duty(uuid,jsonb)'::regprocedure);
  updated := replace(previous, 'perform private.command_activity_duty_base(a.id,item||',
    $guard$if exists (select from private.place_reservations r
       where r.activity_id=a.id and r.person_id=(item->>'personId')::uuid) then
       raise exception 'Gästspelare ingår inte i fördelningen av arbetsuppgifter.' using errcode='23514';
     end if;
     perform private.command_activity_duty_base(a.id,item||$guard$);
  if updated = previous then raise exception 'Unexpected duty assignment command'; end if;
  execute updated;
end $$;
