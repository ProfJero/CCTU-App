-- =====================================================================
-- RLS / privilege escalation test-suite.
-- Runs inside a transaction and ROLLS BACK: nothing is persisted.
-- Usage: paste into the Supabase SQL editor (or run via psql) and read the
-- result table: every row must show pass = true.
-- =====================================================================
begin;

create temp table results (name text, pass boolean, detail text) on commit drop;
grant all on results to authenticated, anon;

-- test users
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice.rls@test.local', '{"full_name":"Alice","student_id":"0999000001"}', now(), now()),
 ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob.rls@test.local',   '{"full_name":"Bob","student_id":"0999000002"}', now(), now()),
 ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.rls@test.local', '{"full_name":"Admin","student_id":"0999000003"}', now(), now());
update public.profiles set role = 'admin', phone = '0240000000' where id = '00000000-0000-0000-0000-0000000000c3';
update public.profiles set phone = '0241111111' where id = '00000000-0000-0000-0000-0000000000a1';
-- test accounts use non-institutional emails, so verify the two students by hand (posting needs it)
update public.profiles set verification_status = 'verified', verified_at = now()
 where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');

insert into results values ('profile auto-created by trigger',
  (select count(*) = 3 from public.profiles where email like '%.rls@test.local'), null);

-- ===================== as Alice (student) ============================
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

do $$ begin
  update public.profiles set role = 'super_admin' where id = auth.uid();
  insert into results values ('student cannot self-promote (column grant)', false, 'update succeeded');
exception when others then insert into results values ('student cannot self-promote (column grant)', true, sqlerrm); end $$;

do $$ begin
  perform public.admin_set_role('00000000-0000-0000-0000-0000000000a1', 'super_admin');
  insert into results values ('student cannot call admin_set_role', false, null);
exception when others then insert into results values ('student cannot call admin_set_role', true, sqlerrm); end $$;

do $$ begin
  perform phone from public.profiles where id = '00000000-0000-0000-0000-0000000000c3';
  insert into results values ('student cannot read other phones', false, null);
exception when others then insert into results values ('student cannot read other phones', true, sqlerrm); end $$;

do $$ begin
  perform * from public.admin_list_users(null, 10, 0);
  insert into results values ('student cannot list users', false, null);
exception when others then insert into results values ('student cannot list users', true, sqlerrm); end $$;

do $$ begin
  perform public.dev_overview();
  insert into results values ('student cannot open dev overview', false, null);
exception when others then insert into results values ('student cannot open dev overview', true, sqlerrm); end $$;

do $$ begin
  insert into public.news (title, body) values ('Hacked news', 'x');
  insert into results values ('student cannot publish news', false, null);
exception when others then insert into results values ('student cannot publish news', true, sqlerrm); end $$;

do $$ declare n int; begin
  update public.hostels set price_min = 1 where true;
  get diagnostics n = row_count;
  insert into results values ('student cannot edit hostels', n = 0, n || ' rows');
end $$;

do $$ declare n int; begin
  update public.app_settings set value = '{"enabled":true}' where key = 'maintenance';
  get diagnostics n = row_count;
  insert into results values ('student cannot change app settings', n = 0, n || ' rows');
end $$;

-- posts: counters/flags cannot be forged
insert into public.posts (content, poll_options) values ('Hello #CCTU world', array['Yes','No']);
do $$ declare p public.posts; begin
  select * into p from public.posts where author_id = auth.uid() limit 1;
  insert into results values ('hashtags extracted', p.hashtags = array['cctu'], array_to_string(p.hashtags, ','));
  insert into results values ('poll counts initialised', p.poll_counts = array[0,0], array_to_string(p.poll_counts, ','));
end $$;

do $$ begin
  insert into public.posts (content, is_announcement) values ('fake official', true);
  insert into results values ('student announcement flag stripped',
    (select not is_announcement from public.posts where content = 'fake official'), null);
end $$;

do $$ begin
  update public.posts set likes_count = 9999 where author_id = auth.uid();
  insert into results values ('student cannot forge likes', false, null);
exception when others then insert into results values ('student cannot forge likes', true, sqlerrm); end $$;

insert into public.post_likes (post_id) select id from public.posts where content like 'Hello%';
insert into public.poll_votes (post_id, option_index) select id, 1 from public.posts where content like 'Hello%';
do $$ declare p public.posts; begin
  select * into p from public.posts where content like 'Hello%';
  insert into results values ('like counter incremented by trigger', p.likes_count = 1, p.likes_count::text);
  insert into results values ('vote counter incremented by trigger', p.poll_counts = array[0,1], array_to_string(p.poll_counts, ','));
end $$;

do $$ begin
  insert into public.poll_votes (post_id, option_index) select id, 0 from public.posts where content like 'Hello%';
  insert into results values ('double vote blocked', false, null);
exception when others then insert into results values ('double vote blocked', true, sqlerrm); end $$;

do $$ begin
  insert into public.post_likes (post_id, user_id) select id, '00000000-0000-0000-0000-0000000000b2' from public.posts limit 1;
  insert into results values ('cannot like on behalf of another user', false, null);
exception when others then insert into results values ('cannot like on behalf of another user', true, sqlerrm); end $$;

-- private data
insert into public.lost_found (type, title, category, description, location, item_date) values ('lost', 'Blue bag', 'Other', 'Blue backpack', 'Library', current_date);
insert into public.tasks (title) values ('Alice secret task');
insert into public.feedback (category, subject, message, anonymous) values ('Welfare', 'Water issue', 'No water in block B for 3 days', true);

-- rate limit: 5 posts / 10 minutes
do $$ begin
  for i in 1..6 loop insert into public.posts (content) values ('spam ' || i); end loop;
  insert into results values ('post rate limit enforced', false, null);
exception when others then insert into results values ('post rate limit enforced', sqlerrm like '%too often%', sqlerrm); end $$;

-- ===================== as Bob (student) ==============================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';

insert into results select 'other users tasks invisible', count(*) = 0, count(*)::text from public.tasks;
insert into results select 'other users feedback invisible', count(*) = 0, count(*)::text from public.feedback;
insert into results select 'other users likes invisible', count(*) = 0, count(*)::text from public.post_likes;

do $$ declare n int; begin
  delete from public.posts where author_id = '00000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  insert into results values ('cannot delete others posts', n = 0, n || ' rows');
end $$;

do $$ declare n int; begin
  update public.posts set content = 'defaced' where author_id = '00000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  insert into results values ('cannot edit others posts', n = 0, n || ' rows');
end $$;

do $$ begin
  insert into public.notifications (title, body) values ('Phish', 'click here');
  insert into results values ('student cannot broadcast notifications', false, null);
exception when others then insert into results values ('student cannot broadcast notifications', true, sqlerrm); end $$;

do $$ begin
  insert into public.hostel_bookings (hostel_id, user_id, status)
  select id, auth.uid(), 'approved' from public.hostels limit 1;
  insert into results values ('cannot self-approve booking', false, null);
exception when others then insert into results values ('cannot self-approve booking', true, sqlerrm); end $$;

do $$ declare n int; begin
  update public.lost_found set status = 'resolved' where reporter_id = '00000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  insert into results values ('cannot resolve others lost & found', n = 0, n || ' rows');
end $$;

insert into results select 'other users RSVPs invisible', count(*) = 0, count(*)::text from public.event_rsvps where user_id <> auth.uid();
insert into results select 'other users club memberships invisible', count(*) = 0, count(*)::text from public.club_members where user_id <> auth.uid();

insert into results select 'audit log hidden from students', count(*) = 0, count(*)::text from public.audit_log;
insert into results select 'daily stats hidden from students', count(*) = 0, count(*)::text from public.daily_stats;

-- ===================== as Admin ======================================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c3","role":"authenticated"}';

do $$ begin
  perform * from public.admin_list_feedback(null, 10, 0);
  insert into results values ('admin can read feedback inbox', true, null);
  insert into results select 'anonymous feedback stays anonymous', bool_and(sender_name = 'Anonymous student' and sender_student_id is null), null
    from public.admin_list_feedback(null, 10, 0) where subject = 'Water issue';
exception when others then insert into results values ('admin can read feedback inbox', false, sqlerrm); end $$;

insert into results select 'admin cannot read feedback table directly', count(*) = 0, count(*)::text from public.feedback;

do $$ begin
  perform public.admin_set_role('00000000-0000-0000-0000-0000000000a1', 'admin');
  insert into results values ('admin (non-super) cannot grant roles', false, null);
exception when others then insert into results values ('admin (non-super) cannot grant roles', true, sqlerrm); end $$;

do $$ begin
  perform public.admin_set_suspended('00000000-0000-0000-0000-0000000000a1', true);
  insert into results values ('admin can suspend a student', true, null);
exception when others then insert into results values ('admin can suspend a student', false, sqlerrm); end $$;

do $$ begin
  insert into public.news (title, body, published) values ('RLS test news', 'body', false);
  insert into results values ('admin can create news', true, null);
  insert into results select 'admin write audited', count(*) >= 1, null from public.audit_log where target_table = 'news';
exception when others then insert into results values ('admin can create news', false, sqlerrm); end $$;

do $$ begin
  update public.posts set is_hidden = true where content like 'Hello%';
  insert into results values ('admin can hide posts', (select is_hidden from public.posts where content like 'Hello%'), null);
end $$;

-- ===================== suspended Alice ===============================
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$ begin
  insert into public.comments (post_id, content) select id, 'hi' from public.posts where content = 'fake official';
  if not found then raise exception 'test setup: target post missing'; end if;
  insert into results values ('suspended user cannot comment', false, null);
exception when others then insert into results values ('suspended user cannot comment', sqlerrm like '%suspended%', sqlerrm); end $$;

-- ===================== anon ==========================================
reset request.jwt.claims;
set local role anon;
do $$ begin
  perform * from public.posts limit 1;
  insert into results values ('anon cannot read posts', false, null);
exception when others then insert into results values ('anon cannot read posts', true, sqlerrm); end $$;
do $$ begin
  perform * from public.profiles limit 1;
  insert into results values ('anon cannot read profiles', false, null);
exception when others then insert into results values ('anon cannot read profiles', true, sqlerrm); end $$;
do $$ begin
  perform public.worker_login_email('0999000001', 'wrong-key');
  insert into results values ('student-id lookup needs worker key', false, null);
exception when others then insert into results values ('student-id lookup needs worker key', true, sqlerrm); end $$;
insert into results select 'anon reads only public settings', bool_and(is_public), count(*)::text from public.app_settings;

reset role;
select name, pass, detail from results order by pass, name;

rollback;
