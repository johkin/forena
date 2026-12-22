create function private.place_activity(a public.activities)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',a.id,'typeId',a.activity_type_id,'title',a.title,
    'startsAt',a.starts_at,'endsAt',a.ends_at,'location',coalesce(a.location,''),
    'responseDueAt',a.response_due_at,'invitationSendAt',a.invitation_send_at)
$$;
create function private.place_details(a public.activities, team uuid, shared integer, players uuid[])
returns jsonb language sql stable set search_path='' as $$
  with allocations as (
    select t.id,t.name,pt.capacity,count(r.person_id) booked from private.place_teams pt
    join public.teams t on t.id=pt.team_id
    left join private.live_places r on r.activity_id=a.id and r.team_id=t.id
    where pt.activity_id=a.id group by t.id,pt.capacity
  )
  select jsonb_build_object(
    'id',a.id,'activity',private.place_activity(a),'capacity',shared,
    'host',(select jsonb_build_object('id',id,'name',name) from public.teams where id=a.team_id),
    'available',case when shared is not null then shared-(select sum(booked) from allocations)
      else (select sum(capacity-booked) from allocations where team=a.team_id or id=team) end,
    'teams',array(select to_jsonb(x) from allocations x where team=a.team_id or x.id=team order by x.name),
    'reservations',array(
      select jsonb_build_object('personId',r.person_id,'name',p.display_name,'response',r.response,'responseDueAt',r.due_at)
      from private.live_places r join public.people p on p.id=r.person_id
      where r.activity_id=a.id and (team=a.team_id or r.team_id=team) order by p.display_name),
    'stopped',exists(select from private.place_reservations r where r.activity_id=a.id
      and (team=a.team_id or r.team_id=team) and (r.released='unsent' or
        (r.released is null and r.invited_at is null and coalesce(r.replacement_due_at,a.response_due_at)<=now()))),
    'unavailableIds',array(
      select person_id from private.place_reservations where activity_id=a.id and person_id=any(players)
      union select person_id from public.invitations where activity_id=a.id and person_id=any(players)),
    'conflicts',array(
      select jsonb_build_object('personId',busy.person_id,'startsAt',other.starts_at,'endsAt',other.ends_at)
      from public.activities other cross join lateral (
        select person_id from public.invitations where activity_id=other.id and response='accepted' and person_id=any(players)
        union select person_id from private.live_places where activity_id=other.id and person_id=any(players)
      ) busy where team<>a.team_id and other.organization_id=a.organization_id and other.id<>a.id
        and other.status='published' and other.starts_at<a.ends_at and other.ends_at>a.starts_at)
  )
$$;
revoke all on function private.place_activity(public.activities),
  private.place_details(public.activities,uuid,integer,uuid[]) from public,anon,authenticated;

create function public.read_activity_places(target_team_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  org uuid:=private.place_organization(target_team_id);
  players uuid[];
begin
  players:=array(select distinct m.person_id from public.memberships m
    where m.team_id=target_team_id and m.organization_id=org and private.rotation_player(target_team_id,m.person_id));
  return jsonb_build_object(
    'timeZone',(select time_zone from public.organizations where id=org),
    'teams',array(select jsonb_build_object('id',id,'name',name) from public.teams
      where organization_id=org and id<>target_team_id order by name),
    'types',array(select jsonb_build_object('id',id,'name',name) from public.activity_types
      where (organization_id is null or organization_id=org) and active order by name),
    'groups',array(select jsonb_build_object('id',id,'name',name) from public.team_groups
      where team_id=target_team_id order by name),
    'players',array(select jsonb_build_object('id',p.id,'name',p.display_name,
      'groupIds',array(select m.group_id from public.team_group_members m join public.team_groups g on g.id=m.group_id
         where m.person_id=p.id and g.team_id=target_team_id),
      'positions',array(select distinct jsonb_array_elements_text(d.values->'positions')
        from private.discipline_values d where d.team_id=target_team_id and d.person_id=p.id and d.scope='teamMembership'
          and jsonb_typeof(d.values->'positions')='array'))
      from public.people p where p.id=any(players) and p.organization_id=org order by p.display_name,p.id),
    'policies',array(select jsonb_build_object('typeId',type_id,'mode',mode,'months',months,'text',instructions)
      from private.place_policies where team_id=target_team_id),
    'activities',array(select private.place_activity(a) from public.activities a
      where a.team_id=target_team_id and a.organization_id=org and a.starts_at>now() and a.status='published'
        and not exists(select from private.place_offers where activity_id=a.id) order by a.starts_at),
    'offers',array(select private.place_details(a,target_team_id,o.capacity,players)
      from private.place_offers o join public.activities a on a.id=o.activity_id and a.team_id=o.host_id
      where a.organization_id=org and a.status='published' and a.starts_at>now()
        and (a.team_id=target_team_id or exists(select from private.place_teams
          where activity_id=a.id and team_id=target_team_id)) order by a.starts_at)
  );
end $$;
revoke all on function public.read_activity_places(uuid) from public,anon;
grant execute on function public.read_activity_places(uuid) to authenticated;

-- Aggregate only for the chosen team's active subgroup. No other team's
-- participant list, internal policy or individual activity details leave SQL.
create function public.activity_place_history(target_team_id uuid,target_group_id uuid,target_type_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  org uuid:=private.place_organization(target_team_id);
  zone text;
  today date;
  first_day date;
  weekend date;
begin
  if not coalesce(public.has_team_permission(target_team_id,'attendance.manage'),false)
    or not exists(select from public.team_groups where team_id=target_team_id and id=target_group_id)
    or not exists(select from private.place_teams t join public.activities a on a.id=t.activity_id
      where t.team_id=target_team_id and a.organization_id=org and a.activity_type_id=target_type_id
        and a.status='published' and a.starts_at>now())
  then raise exception 'Åtkomst saknas för urvalet.' using errcode='42501'; end if;
  select time_zone into zone from public.organizations where id=org;
  today:=(now() at time zone zone)::date;
  weekend:=today-((extract(isodow from today)::int+1)%7);
  first_day:=(today-make_interval(months=>coalesce((select months from private.place_policies
    where team_id=target_team_id and type_id=target_type_id),6)))::date;
  return (with players as (
    select person_id from public.team_group_members where group_id=target_group_id
      and organization_id=org and private.rotation_player(target_team_id,person_id)
  ), outcomes as (
    select r.person_id,r.attendance,r.response,
      a.activity_type_id=target_type_id and a.team_id<>target_team_id as guest,
      t.system_category='session' and a.team_id=target_team_id as training,
      t.system_category='competition' and (a.starts_at at time zone zone)::date between weekend and weekend+1 as game
    from public.activities a join public.activity_types t on t.id=a.activity_type_id
    cross join lateral private.activity_attendance_roster(a,true) r
    join players p on p.person_id=r.person_id
    left join private.place_reservations b on b.activity_id=a.id and b.person_id=r.person_id
    where a.organization_id=org and a.status='published' and a.ends_at<=now() and r.role='participant'
      and a.starts_at>=first_day::timestamp at time zone zone
      and (a.activity_type_id=target_type_id or (a.team_id=target_team_id and t.system_category='session')
        or (t.system_category='competition' and a.starts_at>=weekend::timestamp at time zone zone))
      and b.released is distinct from 'unsent'
  )
  select jsonb_build_object('from',first_day,'through',today,'players',array(
    select jsonb_build_object('personId',p.person_id,
      'attended',count(*) filter(where guest and attendance='present'),
      'unknown',count(*) filter(where guest and attendance='unknown'),
      'offers',count(*) filter(where guest and response is not null),
      'declines',count(*) filter(where guest and response='declined'),
      'sessions',count(*) filter(where training),
      'trained',count(*) filter(where training and attendance='present'),
      'unreported',count(*) filter(where training and attendance='unknown'),
      'played',count(*) filter(where game and attendance='present'),
      'uncertainGames',count(*) filter(where game and attendance='unknown'))
    from players p left join outcomes o using(person_id) group by p.person_id
  )));
end $$;
revoke all on function public.activity_place_history(uuid,uuid,uuid) from public,anon;
grant execute on function public.activity_place_history(uuid,uuid,uuid) to authenticated;
