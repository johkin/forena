begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

select ok(not has_function_privilege('anon', 'public.set_calendar_subscription(text)', 'EXECUTE'),
  'Anonymous clients cannot create or revoke subscriptions');
select ok(not has_function_privilege('anon', 'public.has_calendar_subscription()', 'EXECUTE'),
  'Anonymous clients cannot inspect subscription status');
select ok(not has_function_privilege('anon', 'public.create_calendar_subscription(text)', 'EXECUTE'),
  'Anonymous clients cannot issue an initial link');
select ok(not has_function_privilege('anon', 'public.read_calendar_subscription(text)', 'EXECUTE'),
  'Anonymous clients cannot query subscription data');
select ok(not has_function_privilege('authenticated', 'public.read_calendar_subscription(text)', 'EXECUTE'),
  'Signed-in clients cannot query subscription data directly');
select ok(not has_function_privilege('anon', 'public.read_personal_calendar()', 'EXECUTE'),
  'Anonymous clients cannot read the session calendar');
select ok(not has_function_privilege('authenticated', 'private.personal_calendar_rows(uuid)', 'EXECUTE'),
  'Signed-in clients cannot choose an arbitrary owner');
select ok(not has_table_privilege('authenticated', 'private.calendar_subscriptions', 'SELECT'),
  'Signed-in clients cannot read token digests');

insert into auth.users (id, email, email_confirmed_at, is_anonymous) values
  ('c0000000-0000-4000-8000-000000000001', 'feed-owner@example.test', now(), false),
  ('c0000000-0000-4000-8000-000000000002', 'feed-other@example.test', now(), false);
insert into public.organizations (id, slug, name)
values ('c1000000-0000-4000-8000-000000000001', 'calendar-feed', 'Calendar feed');
insert into public.organization_members (organization_id, user_id, role) values
  ('c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'member'),
  ('c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'member');
insert into public.sections (id, organization_id, slug, name)
values ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'section', 'Section');
insert into public.teams (id, organization_id, section_id, slug, name, season)
values ('c3000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
  'c2000000-0000-4000-8000-000000000001', 'team', 'Team', '2026');
insert into public.activity_types (id, organization_id, slug, name, system_category)
values ('c4000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'practice', 'Practice', 'session');

-- Membership creates each account's person. Give those rows predictable identifiers.
insert into public.people (id, organization_id, user_id, display_name) values
  ('c5000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Owner'),
  ('c5000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 'Other'),
  ('c5000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001', null, 'Child')
on conflict (organization_id, user_id) do update set id = excluded.id, display_name = excluded.display_name;
insert into public.person_guardians (organization_id, person_id, guardian_user_id)
values ('c1000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001');
insert into public.memberships (organization_id, person_id, team_id, role)
select organization_id, id, 'c3000000-0000-4000-8000-000000000001', 'participant'
from public.people where organization_id = 'c1000000-0000-4000-8000-000000000001';

insert into public.activities (id, organization_id, team_id, activity_type_id, title, starts_at, ends_at, status, invitation_send_at)
select id::uuid, 'c1000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000001',
  'c4000000-0000-4000-8000-000000000001', title, now() + interval '2 days', now() + interval '2 days 1 hour', status, send_at
from (values
  ('c6000000-0000-4000-8000-000000000001', 'Sent', 'published', now() - interval '1 hour'),
  ('c6000000-0000-4000-8000-000000000002', 'Scheduled', 'published', now() + interval '1 day'),
  ('c6000000-0000-4000-8000-000000000003', 'Draft', 'draft', null)
) as fixture(id, title, status, send_at);
insert into public.invitations (organization_id, activity_id, person_id, response, responded_at)
select 'c1000000-0000-4000-8000-000000000001', activity_id::uuid, person_id::uuid, response, responded_at
from (values
  ('c6000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000001', 'accepted', now()),
  ('c6000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000002', 'declined', now()),
  ('c6000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000003', 'pending', null),
  ('c6000000-0000-4000-8000-000000000002', 'c5000000-0000-4000-8000-000000000003', 'pending', null)
) as fixture(activity_id, person_id, response, responded_at);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.set_calendar_subscription(repeat('A', 64))$$,
  '23514', null, 'Uppercase digests are invalid');
select throws_ok($$select public.set_calendar_subscription(repeat('a', 63))$$,
  '23514', null, 'Truncated digests are invalid');
select is(jsonb_array_length(public.read_personal_calendar()), 4,
  'The signed-in calendar is restricted to the two family members and two published activities');
select is(public.has_calendar_subscription(), false, 'A new account has no subscription');
select is(public.create_calendar_subscription(repeat('a', 64)), true, 'An initial link can be issued');
select is(public.has_calendar_subscription(), true, 'The account sees its own subscription');
select is(public.create_calendar_subscription(repeat('d', 64)), false, 'A competing initial request cannot replace the link');
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(public.has_calendar_subscription(), false, 'Other accounts do not see the first subscription');
select public.set_calendar_subscription(repeat('b', 64));

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.read_calendar_subscription(repeat('f', 64)), null::jsonb, 'Unknown token has no calendar');
select is(public.read_calendar_subscription(repeat('d', 64)), null::jsonb, 'The competing token is unusable');
select results_eq(
  $$select activity_id, person_id, response
    from jsonb_to_recordset(public.read_calendar_subscription(repeat('a', 64)))
      as feed(activity_id text, person_id text, response text)
    order by activity_id, person_id$$,
  $$values
    ('c6000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000001', 'accepted'),
    ('c6000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000003', 'pending'),
    ('c6000000-0000-4000-8000-000000000002', 'c5000000-0000-4000-8000-000000000001', null),
    ('c6000000-0000-4000-8000-000000000002', 'c5000000-0000-4000-8000-000000000003', null)$$,
  'Only self and child are visible, excluding drafts and hiding future invitations');
select ok(public.read_calendar_subscription(repeat('b', 64)) @> '[{"response":"declined"}]'::jsonb,
  'The other account receives its own decline for the serializer to filter');

reset role;
update public.activities set invitation_audience_kind = 'leaders'
where id = 'c6000000-0000-4000-8000-000000000002';
select is(jsonb_array_length(public.read_calendar_subscription(repeat('a', 64))), 3,
  'A leader meeting is hidden for a child even when the child belongs to the team');
update public.activities set invitation_audience_kind = null
where id = 'c6000000-0000-4000-8000-000000000002';
update public.activities set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'Weather'
where id = 'c6000000-0000-4000-8000-000000000001';
select ok(public.read_calendar_subscription(repeat('a', 64)) @> '[{"status":"cancelled"}]'::jsonb,
  'A cancellation remains in the feed');
delete from public.person_guardians where person_id = 'c5000000-0000-4000-8000-000000000003';
set local role service_role;
select results_eq(
  $$select distinct item->>'person_id' from jsonb_array_elements(public.read_calendar_subscription(repeat('a', 64))) item$$,
  array['c5000000-0000-4000-8000-000000000001'],
  'Removing guardianship immediately hides the child even with a sent invitation');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.set_calendar_subscription(repeat('c', 64));
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.read_calendar_subscription(repeat('a', 64)), null::jsonb, 'Rotation invalidates the previous token');
select is(jsonb_array_length(public.read_calendar_subscription(repeat('c', 64))), 2, 'The rotated token works');

reset role;
update auth.users set email_confirmed_at = null where id = 'c0000000-0000-4000-8000-000000000001';
set local role service_role;
select is(public.read_calendar_subscription(repeat('c', 64)), null::jsonb, 'Unverified accounts lose calendar access');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.set_calendar_subscription(repeat('d', 64))$$,
  '42501', null, 'Unverified accounts cannot create or rotate subscriptions');
select throws_ok($$select public.create_calendar_subscription(repeat('d', 64))$$,
  '42501', null, 'Unverified accounts cannot issue an initial link');
reset role;
update auth.users set email_confirmed_at = now(), is_anonymous = true where id = 'c0000000-0000-4000-8000-000000000001';
set local role service_role;
select is(public.read_calendar_subscription(repeat('c', 64)), null::jsonb, 'Anonymous accounts cannot use an existing subscription');
reset role;
update auth.users set is_anonymous = false where id = 'c0000000-0000-4000-8000-000000000001';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.set_calendar_subscription(null);
select is(public.has_calendar_subscription(), false, 'Revocation clears subscription status for the owner');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(public.read_calendar_subscription(repeat('c', 64)), null::jsonb, 'Revocation invalidates the current token');
select is(jsonb_array_length(public.read_calendar_subscription(repeat('b', 64))), 2, 'Revoking one subscription preserves the other');
reset role;
update public.activities set starts_at = now() - interval '3 hours', response_due_at = now() - interval '3 hours', invitation_send_at = now() - interval '4 hours', ends_at = now() - interval '1 hour'
where id = 'c6000000-0000-4000-8000-000000000001';
select is(jsonb_array_length(public.read_calendar_subscription(repeat('b', 64))), 1,
  'Completed activities are outside the feed');
update public.memberships set ends_on = current_date where person_id = 'c5000000-0000-4000-8000-000000000002';
select is(public.read_calendar_subscription(repeat('b', 64)), '[]'::jsonb,
  'An expired membership without a personal invitation no longer includes the activity');
select * from finish();
rollback;
