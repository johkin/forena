begin;
create extension if not exists pgtap with schema extensions;
select plan(5);
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('ac000000-0000-4000-8000-000000000001','actor@example.invalid',now(),'{}'),
 ('ac000000-0000-4000-8000-000000000002','member@example.invalid',now(),'{}');
insert into public.platform_roles(user_id,role) values('ac000000-0000-4000-8000-000000000001','system_admin');
insert into public.organizations(id,name,slug) values('ac000000-0000-4000-8000-000000000003','Test','test-setup');
insert into public.sections(organization_id,name,slug,created_at) values
 ('ac000000-0000-4000-8000-000000000003','Z','z',now()-interval '1 day'),
 ('ac000000-0000-4000-8000-000000000003','A','a',now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"ac000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.club_setup_status('test-setup')$$,'42501','Forbidden','ordinary actor cannot read status');
select set_config('request.jwt.claims','{"sub":"ac000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is(public.club_setup_status('test-setup'),
 '{"club":{"name":"Test","slug":"test-setup"},"firstSection":{"name":"Z","slug":"z"},"hasAdmin":false,"invitationPending":false}'::jsonb,
 'only public fields, no implicit admin, oldest section first');
select is(public.club_setup_status('absent-setup'),null::jsonb,'unknown club');
reset role;
insert into public.organization_members(organization_id,user_id,role) values
 ('ac000000-0000-4000-8000-000000000003','ac000000-0000-4000-8000-000000000002','admin');
insert into administration.club_admin_invites(organization_id,email,token_hash,invited_by,status,sent_at) values
 ('ac000000-0000-4000-8000-000000000003','invite@example.invalid',repeat('a',64),'ac000000-0000-4000-8000-000000000001','pending',now());
set local role authenticated;
select is(public.club_setup_status('test-setup')->'hasAdmin','true'::jsonb,'explicit club admin counted');
select is(public.club_setup_status('test-setup')->'invitationPending','true'::jsonb,'sent pending invitation counted');
select * from finish();
rollback;
