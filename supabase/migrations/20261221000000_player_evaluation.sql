-- A settings row exists only while the team has enabled the capability.
create table private.player_evaluations (
  team_id uuid primary key references public.teams on delete cascade,
  revision uuid not null default gen_random_uuid(),
  default_groups integer not null default 2 check (default_groups >= 2),
  threshold numeric not null default 7 check (threshold between 0 and 10)
);
create table private.evaluation_metrics (
  team_id uuid references private.player_evaluations on delete cascade,
  id uuid,
  name text not null check (length(trim(name)) > 0),
  kind text not null check (kind in ('ability','development')),
  position integer not null,
  primary key(team_id,id)
);
create table private.evaluation_scores (
  team_id uuid,
  metric_id uuid,
  person_id uuid references public.people on delete cascade,
  value smallint not null check (value between 0 and 10),
  primary key(team_id,metric_id,person_id),
  foreign key(team_id,metric_id) references private.evaluation_metrics on delete cascade
);
alter table private.player_evaluations enable row level security;
alter table private.evaluation_metrics enable row level security;
alter table private.evaluation_scores enable row level security;
revoke all on private.player_evaluations, private.evaluation_metrics, private.evaluation_scores from public, anon, authenticated;

create function public.can_evaluate_players(target_team_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and (public.has_team_permission(target_team_id,'team.manage') or exists (
    select from public.teams t
    join public.organizations o on o.id=t.organization_id
    join public.organization_members om on om.organization_id=o.id and om.user_id=auth.uid()
    join public.people p on p.organization_id=o.id and p.user_id=om.user_id
    join public.memberships m on m.team_id=t.id and m.person_id=p.id
    where t.id=target_team_id and m.role='leader'
      and (now() at time zone o.time_zone)::date between m.starts_on and coalesce(m.ends_on,'infinity'::date)
  ))
$$;

-- A single transaction serializes configuration, score replacement and disable.
create function public.player_evaluation(target_team_id uuid, command jsonb default null, training_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  settings private.player_evaluations;
  admin_access boolean;
  roster uuid[];
  invited uuid[] := '{}';
  accepted uuid[] := '{}';
  metrics jsonb;
  scores jsonb;

begin
  if not public.can_evaluate_players(target_team_id) then
    raise insufficient_privilege;
  end if;
  if command is not null then
    perform from public.teams where id=target_team_id for update;
    if not found or not public.can_evaluate_players(target_team_id) then raise insufficient_privilege; end if;
  end if;
  admin_access := public.has_team_permission(target_team_id,'team.manage');
  select * into settings from private.player_evaluations where team_id=target_team_id for share;
  select array(select distinct m.person_id from public.memberships m
    join public.organizations o on o.id=m.organization_id
    where m.team_id=target_team_id and m.role='participant'
      and (now() at time zone o.time_zone)::date between m.starts_on and coalesce(m.ends_on,'infinity'::date))
    into roster;

  if training_id is not null then
    if command is not null or not exists (
      select from public.activities a join public.activity_types t on t.id=a.activity_type_id
      where a.id=training_id and a.team_id=target_team_id and a.status<>'cancelled' and t.system_category='session'
    ) then return null; end if;
    select coalesce(array_agg(i.person_id),'{}'),coalesce(array_agg(i.person_id) filter(where i.response='accepted'),'{}')
      into invited,accepted from public.invitations i
      where i.activity_id=training_id and i.activity_role='participant';
  end if;

  if command is not null then
    if (command->>'revision')::uuid is distinct from settings.revision then
      raise exception 'Revision conflict' using errcode='PT409';
    end if;
    if command ? 'scores' then
      if settings.team_id is null or jsonb_typeof(command->'scores') is distinct from 'array'
        or command ?| array['metrics','threshold','defaultGroups','enabled'] then raise insufficient_privilege; end if;
      if exists (select from jsonb_array_elements(command->'scores') item
        where not coalesce((item->>'personId')::uuid=any(roster),false)) then
        raise insufficient_privilege;
      end if;
      if exists (select from jsonb_array_elements(command->'scores') item
        where jsonb_typeof(item->'value') is distinct from 'number') then raise check_violation; end if;
      -- Omitted cells are unmodified. Only confirmed metric removal or disable erases grades.
      insert into private.evaluation_scores(team_id,metric_id,person_id,value)
        select target_team_id,(item->>'metricId')::uuid,(item->>'personId')::uuid,(item->>'value')::smallint
        from jsonb_array_elements(command->'scores') item
        on conflict(team_id,metric_id,person_id) do update set value=excluded.value;
    elsif not admin_access then raise insufficient_privilege;
    elsif command->'enabled'='false'::jsonb then
      if command->'confirmDeletion' is distinct from 'true'::jsonb then raise check_violation; end if;
      delete from private.player_evaluations where team_id=target_team_id;
    elsif command->'enabled'='true'::jsonb and settings.team_id is null then
      insert into private.player_evaluations(team_id) values(target_team_id);
    elsif command->'enabled'='true'::jsonb and jsonb_typeof(command->'metrics')='array' then
      if command->'confirmDeletion' is distinct from 'true'::jsonb and exists (
        select from private.evaluation_metrics m where m.team_id=target_team_id
        and not exists(select from jsonb_array_elements(command->'metrics') x where (x->>'id')::uuid=m.id)
      ) then raise check_violation; end if;
      update private.player_evaluations set default_groups=(command->>'defaultGroups')::integer,
        threshold=(command->>'threshold')::numeric where team_id=target_team_id;
      delete from private.evaluation_metrics m where m.team_id=target_team_id
        and not exists(select from jsonb_array_elements(command->'metrics') x where (x->>'id')::uuid=m.id);
      insert into private.evaluation_metrics(team_id,id,name,kind,position)
        select target_team_id,(x->>'id')::uuid,trim(x->>'name'),x->>'kind',n
        from jsonb_array_elements(command->'metrics') with ordinality as entries(x,n)
        on conflict(team_id,id) do update set name=excluded.name,kind=excluded.kind,position=excluded.position;
    else raise check_violation;
    end if;
    update private.player_evaluations set revision=gen_random_uuid() where team_id=target_team_id returning * into settings;
  end if;

  if settings.team_id is null then roster := '{}'; invited := '{}'; accepted := '{}'; end if;
  select jsonb_agg(jsonb_build_object('id',id,'name',name,'kind',kind) order by position)
    into metrics from private.evaluation_metrics where team_id=settings.team_id;
  select jsonb_agg(jsonb_build_object('personId',person_id,'metricId',metric_id,'value',value))
    into scores from private.evaluation_scores where team_id=target_team_id and person_id=any(roster || invited);
  return jsonb_build_object('enabled',settings.team_id is not null,'canConfigure',admin_access,
    'revision',settings.revision,'defaultGroups',coalesce(settings.default_groups,2),'threshold',coalesce(settings.threshold,7),
    'metrics',coalesce(metrics,'[]'),'scores',coalesce(scores,'[]'),'accepted',accepted,
    'players',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by p.display_name,p.id)
      from public.people p where p.id=any(roster || invited)),'[]'));
end $$;
revoke all on function public.can_evaluate_players(uuid), public.player_evaluation(uuid,jsonb,uuid) from public,anon;
grant execute on function public.can_evaluate_players(uuid), public.player_evaluation(uuid,jsonb,uuid) to authenticated;
