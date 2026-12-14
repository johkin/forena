-- A reviewed full report keeps the existing present-list semantics. A partial
-- report only assesses the named people. Positive records still feed history.
alter table public.activity_attendance_reports add column partial boolean not null default false,
  add column needs_review boolean not null default false;
create table public.activity_attendance_exceptions (
  organization_id uuid not null,
  report_id uuid not null,
  person_id uuid not null,
  attendance text not null check (attendance in ('absent','unknown')),
  primary key (report_id, person_id),
  foreign key (report_id, organization_id) references public.activity_attendance_reports(id, organization_id) on delete cascade,
  foreign key (person_id, organization_id) references public.people(id, organization_id) on delete cascade
);
alter table public.activity_attendance_exceptions enable row level security;
revoke all on public.activity_attendance_exceptions from public, anon, authenticated;
grant select on public.activity_attendance_exceptions to authenticated;
create policy "read own or delegated attendance" on public.activity_attendance_exceptions for select to authenticated using (
  exists (select from public.people p where p.id=person_id and p.user_id=auth.uid())
  or exists (select from public.person_guardians g where g.person_id=activity_attendance_exceptions.person_id and g.guardian_user_id=auth.uid())
);

create function private.activity_attendance_roster(a public.activities, include_all_invited boolean default false)
returns table(person_id uuid, display_name text, role text, response text, attendance text)
language sql stable set search_path='' as $$
  with day as (select (a.starts_at at time zone o.time_zone)::date as date from public.organizations o where o.id=a.organization_id),
  members as (
    select m.person_id, min(m.role) as role from public.memberships m, day
    where m.team_id=a.team_id and m.role in ('leader','participant')
      and m.starts_on<=day.date and (m.ends_on is null or m.ends_on>=day.date) group by m.person_id
  ), invited as (select i.person_id,i.activity_role,i.response from public.invitations i where i.activity_id=a.id and (
    include_all_invited or public.has_team_permission(a.team_id,'invitation.manage')
    or exists(select from public.people own where own.id=i.person_id and own.user_id=auth.uid())
    or exists(select from public.person_guardians g where g.person_id=i.person_id and g.guardian_user_id=auth.uid())
  )),
  report as (select r.id,r.partial from public.activity_attendance_reports r where r.activity_id=a.id)
  select p.id,p.display_name,coalesce(i.activity_role,m.role,'participant'),i.response,
    case when present.person_id is not null then 'present'
         when mark.person_id is not null then mark.attendance
         when r.partial=false then 'absent' else 'unknown' end
  from members m full join invited i using(person_id)
  join public.people p on p.id=coalesce(i.person_id,m.person_id) and p.organization_id=a.organization_id
  left join report r on true
  left join public.activity_attendance_records present on present.report_id=r.id and present.person_id=p.id
  left join public.activity_attendance_exceptions mark on mark.report_id=r.id and mark.person_id=p.id;
$$;
revoke all on function private.activity_attendance_roster(public.activities,boolean) from public,anon,authenticated;

create function private.activity_attendance_roster_version(a public.activities)
returns text language sql stable set search_path='' as $$
  select md5(coalesce(string_agg(person_id::text,',' order by person_id),'')) from private.activity_attendance_roster(a)
$$;
revoke all on function private.activity_attendance_roster_version(public.activities) from public,anon,authenticated;

create function public.read_activity_attendance(target_team_id uuid,target_activity_id uuid,page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a public.activities; rows jsonb; report public.activity_attendance_reports;
begin
  select * into a from public.activities where id=target_activity_id and team_id=target_team_id;
  if a.id is null or auth.uid() is null or not coalesce(public.has_team_permission(a.team_id,'attendance.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  if page_offset is null or page_offset not between 0 and 1000000 then raise exception 'Ogiltig sida'; end if;
  select coalesce(jsonb_agg(to_jsonb(page) order by page."personId"),'[]') into rows from (
    select person_id as "personId",display_name as "displayName",role,attendance,response as rsvp
    from private.activity_attendance_roster(a) order by person_id offset page_offset limit 51
  ) page;
  select * into report from public.activity_attendance_reports where activity_id=a.id;
  return jsonb_build_object('activityId',a.id,'teamId',a.team_id,'started',a.starts_at<=now(),
    'cancelled',a.status='cancelled','rosterVersion',private.activity_attendance_roster_version(a),
    'reportedAt',report.reported_at,'partial',coalesce(report.partial,false),
    'needsReview',coalesce(report.needs_review,false),'roster',rows - 50,
    'nextOffset',case when jsonb_array_length(rows)>50 then page_offset+50 end);
end $$;
revoke all on function public.read_activity_attendance(uuid,uuid,integer) from public,anon;
grant execute on function public.read_activity_attendance(uuid,uuid,integer) to authenticated;

create table private.attendance_save_receipts (
  activity_id uuid references public.activities(id) on delete cascade,
  actor uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  changes jsonb not null,
  expires_at timestamptz not null,
  primary key (activity_id, actor, request_id)
);
create index attendance_receipt_expiry on private.attendance_save_receipts(expires_at);
revoke all on private.attendance_save_receipts from public,anon,authenticated;
select cron.schedule('forena-attendance-receipt-expiry','*/10 * * * *',
  $cron$delete from private.attendance_save_receipts where expires_at<=now()$cron$);

create function public.save_activity_attendance_marks(target_team_id uuid,target_activity_id uuid,
  request_id uuid, changes jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.activities; report public.activity_attendance_reports; previous jsonb; current_actor uuid:=auth.uid(); item jsonb; issued_at timestamptz;
begin
  if current_actor is null or not coalesce(public.has_team_permission(target_team_id,'attendance.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  select * into a from public.activities where id=target_activity_id and team_id=target_team_id for update;
  if a.id is null or not coalesce(public.has_team_permission(a.team_id,'attendance.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  if a.starts_at>now() or a.status='cancelled' then raise exception 'Aktiviteten är inte öppen för närvaro'; end if;
  if request_id is null or changes is null or jsonb_typeof(changes)<>'array' or jsonb_array_length(changes) not between 1 and 25
    then raise exception 'Ogiltigt personurval'; end if;
  issued_at:=to_timestamp((('x'||left(replace(request_id::text,'-',''),12))::bit(48)::bigint)/1000.0);
  if substr(request_id::text,15,1)<>'7' or issued_at<=clock_timestamp()-interval '24 hours' or issued_at>clock_timestamp()+interval '5 minutes'
    then raise exception 'Läs om närvarolistan för ett nytt begärans-ID' using errcode='22023'; end if;
  delete from private.attendance_save_receipts where activity_id=a.id and actor=current_actor and expires_at<=clock_timestamp();
  select r.changes into previous from private.attendance_save_receipts r where r.activity_id=a.id and r.actor=current_actor
    and r.request_id=save_activity_attendance_marks.request_id;
  if found then
    if previous<>changes then raise exception 'Begäran har ändrats'; end if;
    return jsonb_build_object('activityId',a.id,'count',jsonb_array_length(changes),'alreadySaved',true);
  end if;
  if (select count(*) from private.attendance_save_receipts r where r.activity_id=a.id and r.actor=current_actor)>=256
    then raise exception 'För många närvarosparningar för denna aktivitet' using errcode='54000'; end if;
  if (select count(distinct (c->>'personId')::uuid) from jsonb_array_elements(changes) c)<>jsonb_array_length(changes)
    or exists(select from jsonb_array_elements(changes) c
      left join private.activity_attendance_roster(a) roster on roster.person_id=(c->>'personId')::uuid
      where roster.person_id is null or roster.attendance is distinct from c->>'expected'
        or coalesce(c->>'attendance','') not in ('absent','present','unknown'))
    then raise exception 'Närvaron eller personurvalet har ändrats' using errcode='40001'; end if;
  insert into public.activity_attendance_reports(organization_id,activity_id,reported_by,partial)
    values(a.organization_id,a.id,current_actor,true)
    on conflict(activity_id) do update set reported_by=excluded.reported_by,reported_at=now()
    returning * into report;
  for item in select value from jsonb_array_elements(changes) loop
    if item->>'attendance'='present' then
      delete from public.activity_attendance_exceptions where report_id=report.id and person_id=(item->>'personId')::uuid;
      insert into public.activity_attendance_records(organization_id,report_id,person_id)
        values(a.organization_id,report.id,(item->>'personId')::uuid) on conflict do nothing;
    else
      delete from public.activity_attendance_records where report_id=report.id and person_id=(item->>'personId')::uuid;
      if item->>'attendance' = (case when report.partial then 'absent' else 'unknown' end) then
        insert into public.activity_attendance_exceptions(organization_id,report_id,person_id,attendance)
          values(a.organization_id,report.id,(item->>'personId')::uuid,item->>'attendance')
          on conflict(report_id,person_id) do update set attendance=excluded.attendance;
      else
        delete from public.activity_attendance_exceptions where report_id=report.id and person_id=(item->>'personId')::uuid;
      end if;
    end if;
  end loop;
  -- A withdrawn assessment also reopens a previously completed report.
  update public.activity_attendance_reports
    set needs_review=report.partial or exists(select from private.activity_attendance_roster(a,true) where attendance='unknown')
    where id=report.id;
  insert into private.attendance_save_receipts values(a.id,current_actor,request_id,changes,issued_at+interval '24 hours');
  return jsonb_build_object('activityId',a.id,'count',jsonb_array_length(changes),'alreadySaved',false);
end $$;
revoke all on function public.save_activity_attendance_marks(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.save_activity_attendance_marks(uuid,uuid,uuid,jsonb) to authenticated;

-- The web editor submits a complete, reviewed list. Serialize it with partial
-- MCP saves and reject edits to a snapshot that another leader has since saved.
create function public.replace_activity_attendance(target_team_id uuid,target_activity_id uuid,
  person_ids uuid[], expected_reported_at timestamptz default null, check_version boolean default true, expected_roster_version text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.activities; r public.activity_attendance_reports;
begin
  if auth.uid() is null or not coalesce(public.has_team_permission(target_team_id,'attendance.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  select * into a from public.activities where id=target_activity_id and team_id=target_team_id for update;
  if a.id is null or not coalesce(public.has_team_permission(a.team_id,'attendance.manage'),false)
    then raise exception 'Åtkomst saknas' using errcode='42501'; end if;
  if a.starts_at>now() or a.status='cancelled' then raise exception 'Närvaron är låst' using errcode='55000'; end if;
  select * into r from public.activity_attendance_reports where activity_id=a.id;
  if (check_version or r.needs_review) and expected_reported_at is distinct from r.reported_at
    then raise exception 'Rapporten har ändrats' using errcode='40001'; end if;
  -- A whole-report save must not assess an invitation-only guest hidden from the leader.
  if exists (select person_id from private.activity_attendance_roster(a,true)
             except select person_id from private.activity_attendance_roster(a))
    then raise exception 'Hela deltagarlistan är inte tillgänglig' using errcode='42501'; end if;
  if expected_roster_version is not null and expected_roster_version <> private.activity_attendance_roster_version(a)
    then raise exception 'Deltagarlistan har ändrats' using errcode='40001'; end if;
  if person_ids is null or exists (select unnest(person_ids) except select person_id from private.activity_attendance_roster(a))
    then raise exception 'Ogiltigt personurval' using errcode='23514'; end if;
  insert into public.activity_attendance_reports(organization_id,activity_id,reported_by,partial)
    values(a.organization_id,a.id,auth.uid(),false)
    on conflict(activity_id) do update set reported_by=excluded.reported_by,reported_at=now(),partial=false,needs_review=false
    returning * into r;
  delete from public.activity_attendance_exceptions where report_id=r.id;
  delete from public.activity_attendance_records where report_id=r.id and not(person_id=any(person_ids));
  insert into public.activity_attendance_records(organization_id,report_id,person_id)
    select a.organization_id,r.id,p from unnest(person_ids) p on conflict do nothing;
  return jsonb_build_object('reportedAt',r.reported_at,'count',cardinality(person_ids));
end $$;
revoke all on function public.replace_activity_attendance(uuid,uuid,uuid[],timestamptz,boolean,text) from public,anon;
grant execute on function public.replace_activity_attendance(uuid,uuid,uuid[],timestamptz,boolean,text) to authenticated;

-- Keep known participation in historical totals while flagging incomplete reports.
-- Full-period totals and activities are computed before the person-record limit.
create or replace function public.read_activity_history(target_team_id uuid, from_date date, through_date date,
 category text, guests_only boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.teams; zone text; can_attend boolean; can_invite boolean; result jsonb;
begin
 select * into t from public.teams where id=target_team_id;
 can_attend:=coalesce(public.has_team_permission(target_team_id,'attendance.manage'),false);
 can_invite:=coalesce(public.has_team_permission(target_team_id,'invitation.manage'),false);
 if auth.uid() is null or t.id is null or not (case when category='work' then can_invite else can_attend end)
 then raise exception 'Not allowed' using errcode='42501'; end if;
 if category is null or category not in ('session','competition','work') or from_date is null or through_date is null
 or through_date<from_date or through_date-from_date>365 then raise exception 'Choose at most 366 days' using errcode='23514'; end if;
 select time_zone into zone from public.organizations where id=t.organization_id;
 with activities as (
   select a.id,a.title,a.starts_at,(a.starts_at at time zone zone)::date as day,r.id as report_id,r.needs_review,r.partial
   from public.activities a join public.activity_types at on at.id=a.activity_type_id
   left join public.activity_attendance_reports r on r.activity_id=a.id
   where a.team_id=t.id and a.organization_id=t.organization_id and a.status<>'cancelled'
     and at.system_category=category and a.starts_at<now()
     and a.starts_at >= (from_date::timestamp at time zone zone)
     and a.starts_at < ((through_date+1)::timestamp at time zone zone)
 ), identities as (
   select a.id as activity_id,ar.person_id from activities a join public.activity_attendance_records ar on ar.report_id=a.report_id where can_attend
   union
   select i.activity_id,i.person_id from activities a join public.invitations i on i.activity_id=a.id where can_invite
   union
   select s.activity_id,s.person_id from activities a join public.activity_duty_slots s on s.activity_id=a.id
   join public.activity_duties d on d.id=s.duty_id
   where category='work' and s.person_id is not null and s.retired_at is null and d.cancelled_at is null
 ), facts as (
   select a.*,p.id as person_id,p.display_name,
   exists(select 1 from public.memberships m where m.person_id=p.id and m.team_id=t.id and m.role='participant'
    and m.starts_on<=a.day and (m.ends_on is null or m.ends_on>=a.day)) as home_member,
   coalesce((select jsonb_agg(distinct other.name) from public.memberships m join public.teams other on other.id=m.team_id
    where m.person_id=p.id and m.organization_id=t.organization_id and other.organization_id=t.organization_id
    and m.team_id<>t.id and m.role='participant' and m.starts_on<=a.day and (m.ends_on is null or m.ends_on>=a.day)), '[]'::jsonb) as other_teams,
   case when not can_attend then null when a.report_id is null then 'unreported'
    when exists(select 1 from public.activity_attendance_records ar where ar.report_id=a.report_id and ar.person_id=p.id) then 'present'
    when coalesce((select e.attendance from public.activity_attendance_exceptions e
      where e.report_id=a.report_id and e.person_id=p.id),case when a.partial then 'unknown' else 'absent' end)='unknown' then 'unreported'
    else 'not_recorded' end as attendance,
   case when can_invite then (select i.response from public.invitations i where i.activity_id=a.id and i.person_id=p.id) end as response,
   case when category='work' then coalesce((select jsonb_agg(jsonb_build_object('name',d.name,'completed',s.completed_at is not null))
    from public.activity_duty_slots s join public.activity_duties d on d.id=s.duty_id
    where s.activity_id=a.id and s.person_id=p.id and s.retired_at is null and d.cancelled_at is null),'[]'::jsonb) else '[]'::jsonb end as duties,
   case when category='work' then exists(select 1 from public.invitations i where i.activity_id=a.id and i.person_id=p.id and i.duty_completed_at is not null) else false end as legacy_work_completed
   from identities x join activities a on a.id=x.activity_id join public.people p on p.id=x.person_id and p.organization_id=t.organization_id
 ), filtered as (
   select * from facts where not guests_only or (not home_member and jsonb_array_length(other_teams)>0)
 ), completed as (
   select * from filtered where
     case when category='work' then legacy_work_completed or exists (
       select 1 from jsonb_array_elements(duties) duty where (duty->>'completed')::boolean
     ) else attendance='present' end
 ), activity_totals as (
   select a.*, (select count(*) from completed c where c.id=a.id) as participation_count
   from activities a
   where not guests_only or exists(select 1 from filtered f where f.id=a.id)
 ), limited as (select * from filtered order by starts_at desc,id,person_id limit 200)
 select jsonb_build_object('team',t.name,'from',from_date,'through',through_date,'category',category,'timeZone',zone,
   'activityCount',(select count(*) from activities),
   'unreportedActivityCount',case when can_attend then (select count(*) from activities where report_id is null or needs_review) end,
   'totalRecords',(select count(*) from filtered),'truncated',(select count(*)>200 from filtered),
   'summary',jsonb_build_object(
     'uniquePeople',(select count(distinct person_id) from completed),
     'participationCount',(select count(*) from completed)),
   'activities',coalesce((select jsonb_agg(jsonb_build_object(
     'id',id,'title',title,'startsAt',starts_at,'attendanceReported',can_attend and report_id is not null and not needs_review,
     'participationCount',participation_count) order by starts_at desc,id) from activity_totals),'[]'::jsonb),
   'records',coalesce((select jsonb_agg(jsonb_build_object('personId',person_id,'name',display_name,'activityId',id,'activity',title,'startsAt',starts_at,
     'otherTeamsAtActivity',other_teams,'memberOfTargetTeamAtActivity',home_member,'attendance',attendance,'invitationResponse',response,
     'duties',duties,'legacyWorkCompleted',legacy_work_completed) order by starts_at desc,id,person_id) from limited),'[]'::jsonb)) into result;
 insert into public.audit_log(organization_id,actor_user_id,action,entity_type,entity_id,details)
 values(t.organization_id,auth.uid(),'activity.history.read','team',t.id::text,
 jsonb_build_object('from',from_date,'through',through_date,'category',category,'guestsOnly',guests_only,'returned',jsonb_array_length(result->'records')));
 return result;
end; $$;
revoke all on function public.read_activity_history(uuid,date,date,text,boolean) from public,anon;
grant execute on function public.read_activity_history(uuid,date,date,text,boolean) to authenticated;
