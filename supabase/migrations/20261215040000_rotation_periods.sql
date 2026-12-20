-- Offers are addressed to one home team. A unique week can only be claimed
-- once. The group is read at creation time and is never the period roster.
create table private.rotation_periods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  home_team_id uuid not null,
  host_team_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  published_at timestamptz,
  revision integer not null default 1,
  unique (id, organization_id, home_team_id, host_team_id),
  foreign key (home_team_id, organization_id) references public.teams(id, organization_id) on delete cascade,
  foreign key (host_team_id, organization_id) references public.teams(id, organization_id) on delete cascade,
  check (host_team_id <> home_team_id)
);

create table private.rotation_members (
  period_id uuid not null references private.rotation_periods on delete cascade,
  person_id uuid not null references public.people on delete cascade,
  active boolean not null default true,
  primary key (period_id, person_id)
);

create table private.rotation_weeks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  home_team_id uuid not null,
  host_team_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  first_id uuid not null,
  second_id uuid not null,
  capacity integer not null check (capacity > 0),
  enabled boolean not null default false,
  period_id uuid,
  revision integer not null default 1,
  unique (home_team_id, host_team_id, week_start),
  foreign key (period_id, organization_id, home_team_id, host_team_id)
    references private.rotation_periods(id, organization_id, home_team_id, host_team_id) on delete cascade,
  foreign key (home_team_id, organization_id) references public.teams(id, organization_id) on delete cascade,
  foreign key (host_team_id, organization_id) references public.teams(id, organization_id) on delete cascade,
  foreign key (first_id, organization_id) references public.activities(id, organization_id) on delete cascade,
  foreign key (second_id, organization_id) references public.activities(id, organization_id) on delete cascade,
  check (host_team_id <> home_team_id and first_id <> second_id)
);

-- A replacement gets a fresh id. Proposals cannot accidentally apply to a
-- different revision, even if a player later returns to the original week.
create table private.rotation_assignments (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references private.rotation_weeks on delete cascade,
  person_id uuid not null references public.people on delete cascade,
  withdrawn_at timestamptz,
  offer_again boolean not null default false
);

create table private.rotation_swaps (
  id uuid primary key default gen_random_uuid(),
  offered_id uuid not null references private.rotation_assignments on delete cascade,
  requested_id uuid not null references private.rotation_assignments on delete cascade,
  proposed_by uuid references auth.users on delete set null,
  accepted_by uuid references auth.users on delete set null,
  accepted_at timestamptz,
  closed_at timestamptz,
  check (offered_id <> requested_id and proposed_by <> accepted_by),
  check (accepted_at is null or closed_at is not null)
);

create index rotation_home on private.rotation_periods(home_team_id);
create index rotation_host on private.rotation_weeks(host_team_id, week_start);
create index rotation_period on private.rotation_weeks(period_id);
create index rotation_first on private.rotation_weeks(first_id);
create index rotation_second on private.rotation_weeks(second_id);
create unique index rotation_place on private.rotation_assignments(week_id, person_id) where withdrawn_at is null;
create index rotation_person on private.rotation_assignments(person_id, week_id);
create unique index rotation_proposal on private.rotation_swaps(least(offered_id,requested_id), greatest(offered_id,requested_id))
  where closed_at is null;

alter table private.rotation_periods enable row level security;
alter table private.rotation_members enable row level security;
alter table private.rotation_weeks enable row level security;
alter table private.rotation_assignments enable row level security;
alter table private.rotation_swaps enable row level security;
revoke all on private.rotation_periods, private.rotation_members, private.rotation_weeks,
  private.rotation_assignments, private.rotation_swaps from public, anon, authenticated;

create function private.rotation_manager(team_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select public.has_team_permission(team_id,'team.view')
    and public.has_team_permission(team_id,'invitation.manage')
$$;

create function private.rotation_family(person_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select private.duty_owns_person(person_id)
$$;

create function private.rotation_player(team_id uuid, person_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from public.memberships m join public.organizations o on o.id = m.organization_id
    where m.team_id = $1 and m.person_id = $2 and m.role = 'participant'
      and (now() at time zone o.time_zone)::date between m.starts_on and coalesce(m.ends_on, 'infinity'::date)
  )
$$;

revoke all on function private.rotation_manager(uuid), private.rotation_family(uuid),
  private.rotation_player(uuid,uuid) from public, anon, authenticated;
