-- =====================================================================
-- Triggers, row level security, grants and RPCs
-- =====================================================================

-- ---------------------------------------------------------------------
-- Counter + anti-spam triggers
-- ---------------------------------------------------------------------
create or replace function private.bump_metric(p_metric text, p_by bigint default 1)
returns void language sql security definer set search_path = '' as $$
  insert into public.daily_stats (day, metric, value) values (current_date, p_metric, p_by)
  on conflict (day, metric) do update set value = public.daily_stats.value + excluded.value;
$$;

-- Generic per-user rate limit: max p_max rows in p_window for the author column
create or replace function private.enforce_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_col text := tg_argv[0];
  v_max int := tg_argv[1]::int;
  v_window interval := tg_argv[2]::interval;
  v_uid uuid;
  v_count int;
begin
  if (select auth.uid()) is null then return new; end if; -- trusted server context
  if public.is_admin() then return new; end if;
  if not public.is_active_user() then
    raise exception 'Your account is suspended' using errcode = '42501';
  end if;
  execute format('select ($1).%I', v_col) into v_uid using new;
  execute format('select count(*) from %I.%I where %I = $1 and created_at > now() - $2',
                 tg_table_schema, tg_table_name, v_col)
    into v_count using v_uid, v_window;
  if v_count >= v_max then
    raise exception 'You are doing that too often. Please wait a moment.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger posts_rate before insert on public.posts for each row execute function private.enforce_rate_limit('author_id', '5', '10 minutes');
create trigger comments_rate before insert on public.comments for each row execute function private.enforce_rate_limit('author_id', '15', '10 minutes');
create trigger lost_found_rate before insert on public.lost_found for each row execute function private.enforce_rate_limit('reporter_id', '5', '1 hour');
create trigger marketplace_rate before insert on public.marketplace for each row execute function private.enforce_rate_limit('seller_id', '5', '1 hour');
create trigger feedback_rate before insert on public.feedback for each row execute function private.enforce_rate_limit('user_id', '5', '1 hour');
create trigger reports_rate before insert on public.reports for each row execute function private.enforce_rate_limit('reporter_id', '10', '1 hour');
create trigger bookings_rate before insert on public.hostel_bookings for each row execute function private.enforce_rate_limit('user_id', '5', '1 day');
create trigger tasks_rate before insert on public.tasks for each row execute function private.enforce_rate_limit('user_id', '30', '1 hour');

-- posts: normalise hashtags + poll counts; never trust client counters
create or replace function private.prepare_post()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.likes_count := 0;
    new.comments_count := 0;
    new.is_hidden := false;
    if new.poll_options is not null then
      new.poll_counts := array_fill(0, array[cardinality(new.poll_options)]);
    else
      new.poll_counts := null;
    end if;
  end if;
  new.hashtags := coalesce((
    select array_agg(distinct lower(m[1])) from (
      select regexp_matches(new.content, '#([A-Za-z0-9_]{2,30})', 'g') as m limit 10) s
  ), '{}');
  return new;
end $$;
create trigger posts_prepare before insert or update of content on public.posts
for each row execute function private.prepare_post();

-- Only admins can mark official announcements / hide
create or replace function private.guard_post_flags()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- nested calls come from our own counter triggers (likes / comments / votes)
  if (select auth.uid()) is null or pg_trigger_depth() > 1 or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.is_announcement := false;
  else
    new.is_announcement := old.is_announcement;
    new.is_hidden := old.is_hidden;
    new.likes_count := old.likes_count;
    new.comments_count := old.comments_count;
    new.poll_counts := old.poll_counts;
    new.poll_options := old.poll_options;
    new.author_id := old.author_id;
  end if;
  return new;
end $$;
create trigger posts_guard before insert or update on public.posts
for each row execute function private.guard_post_flags();

create or replace function private.count_like()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set likes_count = likes_count + 1 where id = new.post_id;
  else
    update public.posts set likes_count = greatest(likes_count - 1, 0) where id = old.post_id;
  end if;
  return null;
end $$;
create trigger post_likes_count after insert or delete on public.post_likes
for each row execute function private.count_like();

create or replace function private.count_comment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set comments_count = comments_count + 1 where id = new.post_id;
    perform private.bump_metric('comments');
  else
    update public.posts set comments_count = greatest(comments_count - 1, 0) where id = old.post_id;
  end if;
  return null;
end $$;
create trigger comments_count after insert or delete on public.comments
for each row execute function private.count_comment();

create or replace function private.count_vote()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set poll_counts[new.option_index + 1] = poll_counts[new.option_index + 1] + 1
    where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set poll_counts[old.option_index + 1] = greatest(poll_counts[old.option_index + 1] - 1, 0)
    where id = old.post_id;
  end if;
  return null;
end $$;
create trigger poll_votes_count after insert or delete on public.poll_votes
for each row execute function private.count_vote();

create or replace function private.validate_vote()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  select cardinality(poll_options) into v_n from public.posts where id = new.post_id and not is_hidden;
  if v_n is null or new.option_index >= v_n then
    raise exception 'Invalid poll option' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger poll_votes_validate before insert on public.poll_votes
for each row execute function private.validate_vote();

create or replace function private.count_rsvp()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ok boolean;
begin
  if tg_op = 'INSERT' then
    update public.events set rsvp_count = rsvp_count + 1
    where id = new.event_id and rsvp_enabled and (capacity is null or rsvp_count < capacity)
    returning true into v_ok;
    if v_ok is null then raise exception 'RSVP is closed or the event is full' using errcode = 'P0001'; end if;
  else
    update public.events set rsvp_count = greatest(rsvp_count - 1, 0) where id = old.event_id;
  end if;
  return null;
end $$;
create trigger event_rsvps_count after insert or delete on public.event_rsvps
for each row execute function private.count_rsvp();

create or replace function private.count_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.clubs set member_count = member_count + 1 where id = new.club_id;
  else
    update public.clubs set member_count = greatest(member_count - 1, 0) where id = old.club_id;
  end if;
  return null;
end $$;
create trigger club_members_count after insert or delete on public.club_members
for each row execute function private.count_member();

create or replace function private.metric_on_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.bump_metric(tg_argv[0]);
  return null;
end $$;
create trigger posts_metric after insert on public.posts for each row execute function private.metric_on_insert('posts');
create trigger lost_found_metric after insert on public.lost_found for each row execute function private.metric_on_insert('lost_found');
create trigger feedback_metric after insert on public.feedback for each row execute function private.metric_on_insert('feedback');
create trigger bookings_metric after insert on public.hostel_bookings for each row execute function private.metric_on_insert('bookings');
create trigger marketplace_metric after insert on public.marketplace for each row execute function private.metric_on_insert('listings');

-- Students may only cancel their own bookings / edit their own pending feedback text
create or replace function private.guard_booking_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or public.is_admin() then
    if new.status is distinct from old.status and new.status in ('approved','declined','waitlisted') then
      insert into public.notifications (user_id, title, body, link, icon)
      select new.user_id, 'Hostel booking ' || new.status,
             'Your request for ' || h.name || ' is now ' || new.status || coalesce('. ' || new.admin_note, ''),
             '/hostels', 'home_work'
      from public.hostels h where h.id = new.hostel_id;
    end if;
    return new;
  end if;
  if new.status <> 'cancelled' or new.hostel_id <> old.hostel_id or new.user_id <> old.user_id
     or new.admin_note is distinct from old.admin_note then
    raise exception 'You can only cancel your booking' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger hostel_bookings_guard before update on public.hostel_bookings
for each row execute function private.guard_booking_update();

create or replace function private.guard_feedback_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() or (select auth.uid()) is null then
    if new.admin_response is distinct from old.admin_response or new.status is distinct from old.status then
      new.responded_by := (select auth.uid());
      insert into public.notifications (user_id, title, body, link, icon)
      values (new.user_id, 'SRC responded: ' || left(new.subject, 80),
              'Status: ' || replace(new.status, '_', ' '), '/voice', 'support_agent');
    end if;
    return new;
  end if;
  raise exception 'Feedback cannot be edited after submission' using errcode = '42501';
end $$;
create trigger feedback_guard before update on public.feedback
for each row execute function private.guard_feedback_update();

-- Audit admin content changes
create or replace function private.audit_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id text;
begin
  if (select auth.uid()) is null then return null; end if;
  v_id := coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id'), (to_jsonb(new) ->> 'key'));
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), lower(tg_op), tg_table_name, v_id,
          case when tg_op = 'DELETE' then jsonb_build_object('title', coalesce(to_jsonb(old) ->> 'title', to_jsonb(old) ->> 'name'))
               else jsonb_build_object('title', coalesce(to_jsonb(new) ->> 'title', to_jsonb(new) ->> 'name')) end);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['news','events','executives','hostels','documents','resources','timetables','clubs','campus_contacts','app_settings'] loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit_change()', t || '_audit', t);
  end loop;
end $$;

-- Notify everyone when news is published (one broadcast row)
create or replace function private.news_broadcast()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then
    insert into public.notifications (user_id, title, body, link, icon, created_by)
    values (null, left(new.title, 120), left(new.body, 200), '/news/' || new.id, 'campaign', new.created_by);
  end if;
  return null;
end $$;
create trigger news_notify after insert or update of published on public.news
for each row execute function private.news_broadcast();

-- ---------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','daily_stats','client_errors','audit_log','app_settings','news','events','event_rsvps',
    'executives','hostels','hostel_bookings','documents','resources','timetables','clubs','club_members','campus_contacts',
    'posts','post_likes','poll_votes','comments','reports','lost_found','marketplace','tasks','feedback','notifications'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- profiles: public directory columns readable by signed-in users; private columns via get_my_profile()
grant select (id, full_name, avatar_url, school, department, level, bio, role, created_at) on public.profiles to authenticated;
grant update (full_name, avatar_url, phone, school, department, level, bio, notifications_seen_at) on public.profiles to authenticated;
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- app settings: public ones readable by anyone (maintenance banner etc.)
grant select on public.app_settings to anon, authenticated;
grant insert, update, delete on public.app_settings to authenticated;
create policy settings_read on public.app_settings for select to anon, authenticated using (is_public or (select public.is_super_admin()));
create policy settings_write on public.app_settings for all to authenticated
  using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

-- monitoring tables: super admin read only; writes happen through SECURITY DEFINER functions
grant select on public.daily_stats, public.client_errors, public.audit_log to authenticated;
create policy stats_read on public.daily_stats for select to authenticated using ((select public.is_super_admin()));
create policy errors_read on public.client_errors for select to authenticated using ((select public.is_super_admin()));
create policy audit_read on public.audit_log for select to authenticated using ((select public.is_admin()));
grant delete on public.client_errors to authenticated;
create policy errors_delete on public.client_errors for delete to authenticated using ((select public.is_super_admin()));

-- Admin-managed content: everyone signed-in reads, admins write
do $$
declare t text;
begin
  foreach t in array array['events','executives','hostels','documents','resources','timetables','clubs','campus_contacts'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_admin()))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select public.is_admin()))', t || '_delete', t);
  end loop;
end $$;

-- news: drafts only visible to admins
grant select, insert, update, delete on public.news to authenticated;
create policy news_read on public.news for select to authenticated using (published or (select public.is_admin()));
create policy news_insert on public.news for insert to authenticated with check ((select public.is_admin()));
create policy news_update on public.news for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy news_delete on public.news for delete to authenticated using ((select public.is_admin()));

-- RSVPs / club membership: own rows
grant select, insert, delete on public.event_rsvps, public.club_members to authenticated;
create policy rsvps_read on public.event_rsvps for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy rsvps_insert on public.event_rsvps for insert to authenticated with check (user_id = (select auth.uid()) and (select public.is_active_user()));
create policy rsvps_delete on public.event_rsvps for delete to authenticated using (user_id = (select auth.uid()));
create policy members_read on public.club_members for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy members_insert on public.club_members for insert to authenticated with check (user_id = (select auth.uid()) and (select public.is_active_user()));
create policy members_delete on public.club_members for delete to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));

-- hostel bookings
grant select, insert on public.hostel_bookings to authenticated;
grant update (status, admin_note) on public.hostel_bookings to authenticated;
create policy bookings_read on public.hostel_bookings for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy bookings_insert on public.hostel_bookings for insert to authenticated with check (user_id = (select auth.uid()) and status = 'pending');
create policy bookings_update on public.hostel_bookings for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

-- posts
grant select on public.posts to authenticated;
grant insert (content, image_url, poll_options, is_announcement) on public.posts to authenticated;
grant update (content, is_hidden, is_announcement) on public.posts to authenticated;
grant delete on public.posts to authenticated;
create policy posts_read on public.posts for select to authenticated
  using (not is_hidden or author_id = (select auth.uid()) or (select public.is_admin()));
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = (select auth.uid()));
create policy posts_update on public.posts for update to authenticated
  using (author_id = (select auth.uid()) or (select public.is_admin()))
  with check (author_id = (select auth.uid()) or (select public.is_admin()));
create policy posts_delete on public.posts for delete to authenticated
  using (author_id = (select auth.uid()) or (select public.is_admin()));
alter table public.posts alter column author_id set default auth.uid();

grant select, insert, delete on public.post_likes, public.poll_votes to authenticated;
create policy likes_read on public.post_likes for select to authenticated using (user_id = (select auth.uid()));
create policy likes_insert on public.post_likes for insert to authenticated with check (user_id = (select auth.uid()) and (select public.is_active_user()));
create policy likes_delete on public.post_likes for delete to authenticated using (user_id = (select auth.uid()));
create policy votes_read on public.poll_votes for select to authenticated using (user_id = (select auth.uid()));
create policy votes_insert on public.poll_votes for insert to authenticated with check (user_id = (select auth.uid()) and (select public.is_active_user()));
alter table public.post_likes alter column user_id set default auth.uid();
alter table public.poll_votes alter column user_id set default auth.uid();

grant select, delete on public.comments to authenticated;
grant insert (post_id, content) on public.comments to authenticated;
alter table public.comments alter column author_id set default auth.uid();
create policy comments_read on public.comments for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and (not p.is_hidden or (select public.is_admin()))));
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = (select auth.uid())
              and exists (select 1 from public.posts p where p.id = post_id and not p.is_hidden));
create policy comments_delete on public.comments for delete to authenticated
  using (author_id = (select auth.uid()) or (select public.is_admin()));

grant select, insert on public.reports to authenticated;
grant update (status) on public.reports to authenticated;
alter table public.reports alter column reporter_id set default auth.uid();
create policy reports_read on public.reports for select to authenticated using ((select public.is_admin()));
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()) and status = 'open');
create policy reports_update on public.reports for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- lost & found / marketplace
grant select, delete on public.lost_found, public.marketplace to authenticated;
grant insert (type, title, category, description, location, item_date, contact, image_url) on public.lost_found to authenticated;
grant update (title, category, description, location, item_date, contact, image_url, status, is_hidden) on public.lost_found to authenticated;
grant insert (title, description, price, category, condition, image_url, contact) on public.marketplace to authenticated;
grant update (title, description, price, category, condition, image_url, contact, status, is_hidden) on public.marketplace to authenticated;
alter table public.lost_found alter column reporter_id set default auth.uid();
alter table public.marketplace alter column seller_id set default auth.uid();
create policy lf_read on public.lost_found for select to authenticated using (not is_hidden or reporter_id = (select auth.uid()) or (select public.is_admin()));
create policy lf_insert on public.lost_found for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy lf_update on public.lost_found for update to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_admin()))
  with check (reporter_id = (select auth.uid()) or (select public.is_admin()));
create policy lf_delete on public.lost_found for delete to authenticated using (reporter_id = (select auth.uid()) or (select public.is_admin()));
create policy mk_read on public.marketplace for select to authenticated using (not is_hidden or seller_id = (select auth.uid()) or (select public.is_admin()));
create policy mk_insert on public.marketplace for insert to authenticated with check (seller_id = (select auth.uid()));
create policy mk_update on public.marketplace for update to authenticated
  using (seller_id = (select auth.uid()) or (select public.is_admin()))
  with check (seller_id = (select auth.uid()) or (select public.is_admin()));
create policy mk_delete on public.marketplace for delete to authenticated using (seller_id = (select auth.uid()) or (select public.is_admin()));

create or replace function private.guard_hidden_flag()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and not public.is_admin() then
    new.is_hidden := old.is_hidden;
  end if;
  return new;
end $$;
create trigger lost_found_hidden before update on public.lost_found for each row execute function private.guard_hidden_flag();
create trigger marketplace_hidden before update on public.marketplace for each row execute function private.guard_hidden_flag();

-- tasks: strictly private
grant select, insert, update, delete on public.tasks to authenticated;
create policy tasks_own on public.tasks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- feedback: owner sees own; admins use admin_list_feedback() (so anonymity holds)
grant select on public.feedback to authenticated;
grant insert (category, subject, message, anonymous) on public.feedback to authenticated;
grant update (status, admin_response) on public.feedback to authenticated;
create policy feedback_read_own on public.feedback for select to authenticated using (user_id = (select auth.uid()));
create policy feedback_insert on public.feedback for insert to authenticated with check (user_id = (select auth.uid()));
create policy feedback_admin_update on public.feedback for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- notifications
grant select on public.notifications to authenticated;
grant insert (user_id, title, body, link, icon) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;
alter table public.notifications alter column created_by set default auth.uid();
create policy notif_read on public.notifications for select to authenticated
  using (user_id is null or user_id = (select auth.uid()) or (select public.is_admin()));
create policy notif_insert on public.notifications for insert to authenticated with check ((select public.is_admin()));
create policy notif_delete on public.notifications for delete to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------
-- Own full profile (includes private columns)
create or replace function public.get_my_profile()
returns public.profiles
language sql stable security definer set search_path = '' as $$
  select * from public.profiles where id = (select auth.uid())
$$;

-- Set student ID once (e.g. after Google sign-in)
create or replace function public.complete_profile(p_student_id text, p_full_name text, p_school text, p_department text, p_level text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not signed in' using errcode = '42501'; end if;
  update public.profiles
     set student_id = coalesce(student_id, upper(trim(p_student_id))),
         full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
         school = p_school, department = p_department, level = p_level
   where id = (select auth.uid());
exception when unique_violation then
  raise exception 'That student ID is already registered' using errcode = '23505';
end $$;

create or replace function public.unread_notification_count()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from (
    select 1 from public.notifications n, public.profiles p
    where p.id = (select auth.uid())
      and (n.user_id is null or n.user_id = p.id)
      and n.created_at > p.notifications_seen_at
      and n.created_at > p.created_at - interval '14 days'
    limit 99) s
$$;

create or replace function public.trending_hashtags(p_limit int default 8)
returns table (tag text, uses bigint)
language sql stable security definer set search_path = '' as $$
  select t, count(*) from public.posts, unnest(hashtags) t
  where created_at > now() - interval '14 days' and not is_hidden
  group by t order by 2 desc limit least(p_limit, 20)
$$;

-- Lightweight analytics: one upsert per metric per day
create or replace function public.track(p_metric text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_metric not in ('session','page_home','page_community','page_toolkit','page_hostels','page_documents',
                      'page_events','page_voice','page_admin','page_dev','download','install') then
    return;
  end if;
  perform private.bump_metric(p_metric);
end $$;

-- Client error logging: truncated, capped at 200 per day
create or replace function public.log_client_error(p_message text, p_stack text, p_url text, p_ua text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_today int;
begin
  select value into v_today from public.daily_stats where day = current_date and metric = 'client_errors';
  perform private.bump_metric('client_errors');
  if coalesce(v_today, 0) >= 200 then return; end if;
  insert into public.client_errors (user_id, message, stack, url, user_agent)
  values ((select auth.uid()), left(coalesce(p_message, 'unknown'), 500), left(p_stack, 2000), left(p_url, 300), left(p_ua, 300));
end $$;

-- Admin: feedback inbox (masks anonymous senders)
create or replace function public.admin_list_feedback(p_status text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, category text, subject text, message text, anonymous boolean, status text, admin_response text,
               created_at timestamptz, updated_at timestamptz, sender_name text, sender_student_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select f.id, f.category, f.subject, f.message, f.anonymous, f.status, f.admin_response, f.created_at, f.updated_at,
         case when f.anonymous then 'Anonymous student' else p.full_name end,
         case when f.anonymous then null else p.student_id end
  from public.feedback f left join public.profiles p on p.id = f.user_id
  where p_status is null or f.status = p_status
  order by f.created_at desc
  limit least(p_limit, 100) offset greatest(p_offset, 0);
end $$;

-- Admin: user directory with private fields
create or replace function public.admin_list_users(p_search text default null, p_limit int default 25, p_offset int default 0)
returns table (id uuid, full_name text, student_id text, email text, phone text, department text, level text,
               role public.app_role, is_suspended boolean, created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select p.id, p.full_name, p.student_id, p.email, p.phone, p.department, p.level, p.role, p.is_suspended, p.created_at, u.last_sign_in_at
  from public.profiles p join auth.users u on u.id = p.id
  where p_search is null or p_search = ''
     or p.full_name ilike '%' || p_search || '%' or p.student_id ilike '%' || p_search || '%' or p.email ilike '%' || p_search || '%'
  order by p.created_at desc
  limit least(p_limit, 100) offset greatest(p_offset, 0);
end $$;

create or replace function public.admin_set_role(p_user uuid, p_role public.app_role)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'Only a super admin can change roles' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) then raise exception 'You cannot change your own role' using errcode = '42501'; end if;
  update public.profiles set role = p_role where id = p_user;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), 'set_role', 'profiles', p_user::text, jsonb_build_object('role', p_role));
end $$;

create or replace function public.admin_set_suspended(p_user uuid, p_suspended boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_target public.app_role;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select role into v_target from public.profiles where id = p_user;
  if v_target <> 'student' and not public.is_super_admin() then
    raise exception 'Only a super admin can suspend staff accounts' using errcode = '42501';
  end if;
  if p_user = (select auth.uid()) then raise exception 'You cannot suspend yourself' using errcode = '42501'; end if;
  update public.profiles set is_suspended = p_suspended where id = p_user;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), case when p_suspended then 'suspend' else 'unsuspend' end, 'profiles', p_user::text, null);
end $$;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'students', (select count(*) from public.profiles),
    'new_this_week', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'open_feedback', (select count(*) from public.feedback where status in ('open','in_review')),
    'pending_bookings', (select count(*) from public.hostel_bookings where status = 'pending'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'posts_today', (select count(*) from public.posts where created_at > current_date),
    'open_lost_found', (select count(*) from public.lost_found where status = 'open')
  );
end $$;

-- Developer dashboard: database health vs. free tier limits
create or replace function public.dev_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'db_size_bytes', pg_database_size(current_database()),
    'db_limit_bytes', 500 * 1024 * 1024,
    'auth_users', (select count(*) from auth.users),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'mau_limit', 50000,
    'connections', (select count(*) from pg_stat_activity where datname = current_database()),
    'roles', (select jsonb_object_agg(role, n) from (select role, count(*) n from public.profiles group by role) r),
    'suspended', (select count(*) from public.profiles where is_suspended),
    'tables', (select jsonb_agg(jsonb_build_object('name', relname, 'rows', n_live_tup,
                      'bytes', pg_total_relation_size(relid)) order by pg_total_relation_size(relid) desc)
               from pg_stat_user_tables where schemaname = 'public'),
    'errors_24h', (select count(*) from public.client_errors where created_at > now() - interval '24 hours'),
    'cron', (select coalesce(jsonb_agg(jsonb_build_object('job', j.jobname, 'schedule', j.schedule,
                      'last_status', (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1),
                      'last_run', (select d.start_time from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1))), '[]'::jsonb)
             from cron.job j),
    'server_time', now(),
    'pg_version', current_setting('server_version')
  ) into v;
  return v;
end $$;

-- Worker-only: resolve the email for a student ID (for "login with Student ID").
-- Requires the shared secret held only by the cctu-api Worker, so the mapping
-- is never exposed to browsers.
create or replace function public.worker_login_email(p_student_id text, p_key text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_hash text; v_email text;
begin
  select value into v_hash from private.config where key = 'worker_key_sha256';
  if v_hash is null or p_key is null
     or encode(extensions.digest(p_key, 'sha256'), 'hex') <> v_hash then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select email into v_email from public.profiles where student_id = upper(trim(p_student_id)) and not is_suspended;
  return v_email;
end $$;

-- Bootstrap: run from the SQL editor (postgres) only
create or replace function private.bootstrap_super_admin(p_email text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set role = 'super_admin' where lower(email) = lower(p_email);
  if not found then return 'No profile with that email. Register on the app first.'; end if;
  return 'OK: ' || p_email || ' is now super_admin';
end $$;

-- Lock down function execution
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function public.my_role(), public.is_admin(), public.is_super_admin(), public.is_active_user(),
  public.get_my_profile(), public.complete_profile(text, text, text, text, text), public.unread_notification_count(),
  public.trending_hashtags(int), public.track(text), public.log_client_error(text, text, text, text),
  public.admin_list_feedback(text, int, int), public.admin_list_users(text, int, int),
  public.admin_set_role(uuid, public.app_role), public.admin_set_suspended(uuid, boolean),
  public.admin_overview(), public.dev_overview() to authenticated;
grant execute on function public.worker_login_email(text, text) to anon;
grant execute on function public.track(text), public.log_client_error(text, text, text, text) to anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- role helpers must be callable inside policies evaluated for anon
grant execute on function public.my_role(), public.is_admin(), public.is_super_admin(), public.is_active_user() to anon;
