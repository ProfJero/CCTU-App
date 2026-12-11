-- =====================================================================
-- RLS tests for verification, SRC cards, banners, push, account deletion
-- and unpublished content (migrations 20261212000001..7), per role:
-- anon, unverified student, verified student, admin, super_admin.
-- Runs in a transaction and ROLLS BACK. Every row must show pass = true.
-- =====================================================================
begin;
create temp table results (name text, pass boolean, detail text) on commit drop;
grant all on results to authenticated, anon;
create temp table ctx (k text primary key, v text) on commit drop;
grant all on ctx to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at, email_confirmed_at)
values
 ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'vera.v2@test.local', '{"full_name":"Vera Verified","student_id":"0999100001"}', now(), now(), now()),
 ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'uma.v2@test.local',  '{"full_name":"Uma Unverified","student_id":"0999100002"}', now(), now(), now()),
 ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adam.v2@test.local', '{"full_name":"Adam Admin","student_id":"0999100003"}', now(), now(), now()),
 ('00000000-0000-0000-0000-00000000d004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sam.v2@test.local',  '{"full_name":"Sam Super","student_id":"0999100004"}', now(), now(), now()),
 ('00000000-0000-0000-0000-00000000d005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dan.v2@test.local',  '{"full_name":"Dan Duplicate","student_id":"0999100001"}', now(), now(), now()),
 ('00000000-0000-0000-0000-00000000d006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inst.v2@cctu.edu.gh', '{"full_name":"Ivy Institutional","student_id":"0999100006"}', now(), now(), null);
update public.profiles set verification_status = 'verified', verified_at = now() where id = '00000000-0000-0000-0000-00000000d001';
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000d003';
update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-00000000d004';

-- sign-up rules
insert into results select 'non-institutional sign-up starts unverified', verification_status = 'unverified', verification_status
  from public.profiles where id = '00000000-0000-0000-0000-00000000d002';
insert into results select 'taken student ID goes to pending_student_id', student_id is null and pending_student_id = '0999100001', coalesce(pending_student_id, 'null')
  from public.profiles where id = '00000000-0000-0000-0000-00000000d005';
insert into results select '@cctu.edu.gh not verified before email confirmation', verification_status = 'unverified', verification_status
  from public.profiles where id = '00000000-0000-0000-0000-00000000d006';
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000d006';
insert into results select '@cctu.edu.gh auto-verified after email confirmation', verification_status = 'verified', verification_status
  from public.profiles where id = '00000000-0000-0000-0000-00000000d006';
do $$ begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-00000000d007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bad.v2@test.local', '{"full_name":"Bad Id","student_id":"ABC/12"}', now(), now());
  insert into results select 'invalid student ID format is dropped at sign-up', student_id is null, coalesce(student_id, 'null')
    from public.profiles where id = '00000000-0000-0000-0000-00000000d007';
exception when others then insert into results values ('invalid student ID format is dropped at sign-up', false, sqlerrm); end $$;
do $$ begin
  update public.profiles set student_id = 'TST0001' where id = '00000000-0000-0000-0000-00000000d002';
  insert into results values ('DB rejects non-digit student IDs', false, null);
exception when others then insert into results values ('DB rejects non-digit student IDs', true, sqlerrm); end $$;

insert into public.events (title, starts_on, published) values ('Hidden v2 event', current_date + 3, false);
insert into public.banners (title, active) values ('Inactive v2 banner', false);

-- ============================ unverified student (Uma)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}';

do $$ begin
  insert into public.posts (content) values ('unverified post');
  insert into results values ('unverified cannot post', false, null);
exception when others then insert into results values ('unverified cannot post', true, sqlerrm); end $$;
do $$ begin
  insert into public.marketplace (title, description, price, category, condition) values ('Book', 'A book for sale', 10, 'Books', 'used');
  insert into results values ('unverified cannot list in marketplace', false, null);
exception when others then insert into results values ('unverified cannot list in marketplace', true, sqlerrm); end $$;
do $$ begin
  insert into public.hostel_bookings (hostel_id, phone) select id, '0240000000' from public.hostels limit 1;
  if not found then raise exception 'no hostel to test with'; end if;
  insert into results values ('unverified cannot book hostels', false, null);
exception when others then insert into results values ('unverified cannot book hostels', sqlerrm not like 'no hostel%', sqlerrm); end $$;
do $$ begin
  update public.profiles set verification_status = 'verified' where id = auth.uid();
  insert into results values ('student cannot self-verify', false, null);
exception when others then insert into results values ('student cannot self-verify', true, sqlerrm); end $$;
insert into results select 'unverified card is not active', (public.get_my_card()->>'active')::boolean = false, public.get_my_card()->>'active';
insert into ctx select 'uma_code', public.get_my_card()->>'code';
do $$ begin
  perform public.request_verification('cctu/verification/00000000-0000-0000-0000-00000000d001/x', 'jpg');
  insert into results values ('cannot submit someone else''s ID photo', false, null);
exception when others then insert into results values ('cannot submit someone else''s ID photo', true, sqlerrm); end $$;
select public.request_verification('cctu/verification/00000000-0000-0000-0000-00000000d002/id1', 'jpg');
reset role;
insert into results select 'can submit own ID photo', verification_requested_at is not null and id_photo_public_id like 'cctu/verification/00000000-0000-0000-0000-00000000d002/%', null
  from public.profiles where id = '00000000-0000-0000-0000-00000000d002';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}';
do $$ begin
  perform * from public.admin_verification_queue('pending', null, 10, 0);
  insert into results values ('student cannot open verification queue', false, null);
exception when others then insert into results values ('student cannot open verification queue', true, sqlerrm); end $$;
do $$ begin
  perform * from public.admin_verification_photo('00000000-0000-0000-0000-00000000d002');
  insert into results values ('student cannot read ID photo ids', false, null);
exception when others then insert into results values ('student cannot read ID photo ids', true, sqlerrm); end $$;
do $$ begin
  insert into public.banners (title) values ('Student banner');
  insert into results values ('student cannot create banners', false, null);
exception when others then insert into results values ('student cannot create banners', true, sqlerrm); end $$;
insert into results select 'student cannot see inactive banners', count(*) = 0, count(*)::text from public.banners where title = 'Inactive v2 banner';
insert into results select 'student cannot see unpublished events', count(*) = 0, count(*)::text from public.events where title = 'Hidden v2 event';
do $$ begin
  perform public.save_push_subscription('https://evil.example.com/push/1', 'k', 'a', null);
  insert into results values ('push endpoint must be a real push service', false, null);
exception when others then insert into results values ('push endpoint must be a real push service', true, sqlerrm); end $$;
do $$ begin
  perform public.save_push_subscription('https://fcm.googleapis.com/fcm/send/uma-device', 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', 'tBHItJI5svbpez7KI4CCXg', 'test');
  insert into results select 'own push subscription saved and visible', count(*) = 1, count(*)::text from public.push_subscriptions;
exception when others then insert into results values ('own push subscription saved and visible', false, sqlerrm); end $$;
do $$ begin
  perform public.admin_start_push_broadcast('x', 'y', null);
  insert into results values ('student cannot start push broadcast', false, null);
exception when others then insert into results values ('student cannot start push broadcast', true, sqlerrm); end $$;
do $$ begin
  perform public.delete_my_account('yes');
  insert into results values ('account deletion needs typed DELETE', false, null);
exception when others then insert into results values ('account deletion needs typed DELETE', true, sqlerrm); end $$;

-- ============================ verified student (Vera)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d001","role":"authenticated"}';
do $$ begin
  insert into public.posts (content) values ('verified v2 post');
  insert into results values ('verified student can post', true, null);
exception when others then insert into results values ('verified student can post', false, sqlerrm); end $$;
insert into results select 'my_reactions works', public.my_reactions(array(select id from public.posts limit 5)) ? 'likes', null;
insert into results select 'verified card is active', (public.get_my_card()->>'active')::boolean, null;
insert into ctx select 'vera_code', public.get_my_card()->>'code';
insert into results select 'card code is long and random', char_length(v) >= 20, char_length(v)::text from ctx where k = 'vera_code';
insert into results select 'other students push subscriptions invisible', count(*) = 0, count(*)::text from public.push_subscriptions;
insert into results select 'other students cards invisible', count(*) = 0, count(*)::text from public.student_cards where user_id <> auth.uid();

do $$ begin
  update public.student_cards set links = '[{"kind":"website","url":"javascript:alert(1)"}]' where user_id = auth.uid();
  insert into results values ('javascript: links rejected', false, null);
exception when others then insert into results values ('javascript: links rejected', true, sqlerrm); end $$;
do $$ begin
  update public.student_cards set links = '[{"kind":"website","url":"http://example.com"}]' where user_id = auth.uid();
  insert into results values ('plain http links rejected', false, null);
exception when others then insert into results values ('plain http links rejected', true, sqlerrm); end $$;
do $$ begin
  update public.student_cards set links = '[{"kind":"x","url":"https://a.com"},{"kind":"x","url":"https://b.com"},{"kind":"x","url":"https://c.com"},{"kind":"x","url":"https://d.com"},{"kind":"x","url":"https://e.com"},{"kind":"x","url":"https://f.com"}]' where user_id = auth.uid();
  insert into results values ('more than 5 links rejected', false, null);
exception when others then insert into results values ('more than 5 links rejected', true, sqlerrm); end $$;
do $$ begin
  update public.student_cards set mode = 'link', target_url = 'data:text/html,hi' where user_id = auth.uid();
  insert into results values ('data: direct link rejected', false, null);
exception when others then insert into results values ('data: direct link rejected', true, sqlerrm); end $$;
do $$ begin
  update public.student_cards set links_disabled = false, code = 'chosen-code-chosen-code' where user_id = auth.uid();
  insert into results values ('student cannot set own code or links_disabled', false, null);
exception when others then insert into results values ('student cannot set own code or links_disabled', true, sqlerrm); end $$;
update public.student_cards set links = '[{"kind":"instagram","url":"https://instagram.com/vera"}]', show_phone = false where user_id = auth.uid();
insert into results select 'valid https link saved', jsonb_array_length(links) = 1, null from public.student_cards where user_id = auth.uid();

-- ============================ anon
reset request.jwt.claims;
set local role anon;
do $$ declare r jsonb; begin
  r := public.card_lookup((select v from ctx where k = 'vera_code'));
  insert into results values ('anon sees active public card', r->>'status' = 'active' and r->>'viewer' = 'public', r->>'status');
  insert into results values ('public card hides student ID and email', not (r ? 'student_id') and not (r ? 'email'), null);
  insert into results values ('public card hides phone by default', r->>'phone' is null, null);
  insert into results values ('public card shows links', jsonb_array_length(r->'links') = 1, null);
end $$;
insert into results select 'unverified card shows only pending to anon', public.card_lookup((select v from ctx where k = 'uma_code')) = '{"status":"pending"}'::jsonb, public.card_lookup((select v from ctx where k = 'uma_code'))::text;
insert into results select 'unknown code is not_found', public.card_lookup('AAAAAAAAAAAAAAAAAAAAAAAA')->>'status' = 'not_found', null;
do $$ begin
  perform * from public.student_cards limit 1;
  insert into results values ('anon cannot read card table', false, null);
exception when others then insert into results values ('anon cannot read card table', true, sqlerrm); end $$;
do $$ begin
  perform * from public.banners limit 1;
  insert into results values ('anon cannot read banners table', false, null);
exception when others then insert into results values ('anon cannot read banners table', true, sqlerrm); end $$;
do $$ begin
  perform public.worker_report_card('wrong-key', (select v from ctx where k = 'vera_code'), 'spam', 'src', null);
  insert into results values ('card reports need the worker key', false, null);
exception when others then insert into results values ('card reports need the worker key', true, sqlerrm); end $$;
do $$ begin
  perform * from public.worker_claim_push('wrong-key', 10);
  insert into results values ('push outbox needs the worker key', false, null);
exception when others then insert into results values ('push outbox needs the worker key', true, sqlerrm); end $$;
do $$ begin
  perform public.request_verification(null, null);
  insert into results values ('anon cannot request verification', false, null);
exception when others then insert into results values ('anon cannot request verification', true, sqlerrm); end $$;

-- ============================ admin (Adam)
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d003","role":"authenticated"}';
insert into results select 'admin counts as verified', public.is_verified(), null;
insert into results select 'admin sees pending student in queue', count(*) = 1, count(*)::text from public.admin_verification_queue('pending', 'Uma', 10, 0);
insert into results select 'admin sees ID dispute', count(*) = 1, count(*)::text from public.admin_verification_queue('disputes', 'Dan', 10, 0);
do $$ declare r jsonb; begin
  r := public.card_lookup((select v from ctx where k = 'uma_code'));
  insert into results values ('admin scan shows verification view', r->>'viewer' = 'staff' and r->>'student_id' = '0999100002' and (r->>'card_active')::boolean = false, r::text);
end $$;
select public.admin_verify_student('00000000-0000-0000-0000-00000000d002', true, null);
select public.admin_assign_student_id('00000000-0000-0000-0000-00000000d005', '0999100001', 'checked ID card');
insert into results select 'verification is audit-logged', count(*) >= 1, count(*)::text from public.audit_log where target_id = '00000000-0000-0000-0000-00000000d002';
reset role;
insert into results select 'admin can verify a student', verification_status = 'verified' and verified_by = '00000000-0000-0000-0000-00000000d003', verification_status
  from public.profiles where id = '00000000-0000-0000-0000-00000000d002';
insert into results select 'admin dispute resolution moves the ID', (select student_id from public.profiles where id = '00000000-0000-0000-0000-00000000d005') = '0999100001'
  and (select student_id from public.profiles where id = '00000000-0000-0000-0000-00000000d001') is null, null;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d003","role":"authenticated"}';
do $$ begin
  perform public.admin_set_card_links('00000000-0000-0000-0000-00000000d001', true, 'Scam link');
  insert into results select 'admin can disable card links', (public.card_lookup((select v from ctx where k = 'vera_code'))->>'links_disabled')::boolean, null;
exception when others then insert into results values ('admin can disable card links', false, sqlerrm); end $$;
do $$ begin
  insert into public.banners (title, link_url) values ('Bad banner', 'javascript:alert(1)');
  insert into results values ('banner javascript: link rejected', false, null);
exception when others then insert into results values ('banner javascript: link rejected', true, sqlerrm); end $$;
do $$ begin
  insert into public.banners (title, link_url, image_url) values ('Good banner', '/events', 'https://res.cloudinary.com/demo/image/upload/v1/cctu/banners/x.jpg');
  insert into results values ('admin can create banners', true, null);
exception when others then insert into results values ('admin can create banners', false, sqlerrm); end $$;
insert into results select 'admin sees inactive banners', count(*) = 1, count(*)::text from public.banners where title = 'Inactive v2 banner';
insert into results select 'admin sees unpublished events', count(*) = 1, count(*)::text from public.events where title = 'Hidden v2 event';
do $$ declare n int; begin
  update public.events set published = true where title = 'Hidden v2 event';
  get diagnostics n = row_count;
  insert into results values ('admin can publish an event', n = 1, n || ' rows');
end $$;
do $$ begin
  perform public.admin_start_push_broadcast('Test', 'Body', '/events');
  insert into results values ('admin can start a push broadcast (audited)', (select count(*) >= 1 from public.audit_log where action = 'push_broadcast'), null);
exception when others then insert into results values ('admin can start a push broadcast (audited)', false, sqlerrm); end $$;
insert into results select 'admin cannot read push subscriptions', count(*) = 0, count(*)::text from public.push_subscriptions;
do $$ begin
  perform public.admin_set_role('00000000-0000-0000-0000-00000000d002', 'admin');
  insert into results values ('admin cannot grant roles', false, null);
exception when others then insert into results values ('admin cannot grant roles', true, sqlerrm); end $$;

-- ============================ super admin (Sam)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d004","role":"authenticated"}';
insert into results select 'super admin counts as verified', public.is_verified(), null;
do $$ begin
  perform public.admin_set_role('00000000-0000-0000-0000-00000000d002', 'admin');
  insert into results values ('super admin can grant roles', true, null);
exception when others then insert into results values ('super admin can grant roles', false, sqlerrm); end $$;

-- ============================ account deletion (Uma, now an admin)
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000d002","role":"authenticated"}';
select public.delete_my_account('DELETE');
reset role;
insert into results values ('account deletion removes the user', not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000d002'), null);
insert into results select 'deletion cascades to card and push subscriptions',
  not exists (select 1 from public.student_cards where user_id = '00000000-0000-0000-0000-00000000d002')
  and not exists (select 1 from public.push_subscriptions where user_id = '00000000-0000-0000-0000-00000000d002'), null;

select name, pass, detail from results order by pass, name;
rollback;
