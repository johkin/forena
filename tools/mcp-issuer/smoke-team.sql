-- Apply only to the disposable local seed used by preview-smoke.mjs.
begin;
insert into public.teams (id, organization_id, section_id, slug, name, season)
select '20000000-0000-4000-8000-000000000099', organization_id, section_id,
       'mcp-testlag-b', 'Syntetiskt testlag B', season
from public.teams where id = '20000000-0000-0000-0000-000000000001'
on conflict (id) do nothing;

insert into public.memberships (organization_id, person_id, team_id, role)
select organization_id, id, '20000000-0000-4000-8000-000000000099', 'participant'
from public.people where user_id = '50000000-0000-0000-0000-000000000001'
on conflict do nothing;

insert into public.team_access_assignments (organization_id, team_id, person_id, access_profile_id)
select organization_id, '20000000-0000-4000-8000-000000000099', person_id, access_profile_id
from public.team_access_assignments where team_id = '20000000-0000-0000-0000-000000000001'
on conflict do nothing;
commit;
