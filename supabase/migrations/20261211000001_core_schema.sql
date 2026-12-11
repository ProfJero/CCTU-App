-- =====================================================================
-- CCTU SRC App — core schema
-- Designed for the Supabase FREE tier:
--   * no Supabase Storage (media lives on Cloudinary)
--   * denormalised counters maintained by triggers (no COUNT(*) on hot paths)
--   * broadcast notifications (one row for everyone, no fan-out writes)
--   * per-day aggregated metrics instead of raw analytics events
--   * length CHECKs on every free-text column so the 500 MB cap lasts
--   * pg_cron retention jobs (see the next migration)
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.app_role as enum ('student', 'admin', 'super_admin');

-- ---------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  student_id text unique check (student_id ~ '^[A-Za-z0-9/\-]{4,20}$'),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 25),
  avatar_url text check (char_length(avatar_url) <= 500),
  school text check (char_length(school) <= 60),
  department text check (char_length(department) <= 120),
  level text check (char_length(level) <= 20),
  bio text check (char_length(bio) <= 300),
  role public.app_role not null default 'student',
  is_suspended boolean not null default false,
  notifications_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_role_idx on public.profiles (role) where role <> 'student';
create index profiles_created_idx on public.profiles (created_at desc);

-- Role helpers (SECURITY DEFINER so they can be used inside RLS without recursion)
create or replace function public.my_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select case when p.is_suspended then 'student'::public.app_role else p.role end
  from public.profiles p where p.id = (select auth.uid())
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select public.my_role()) in ('admin', 'super_admin'), false)
$$;

create or replace function public.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select public.my_role()) = 'super_admin', false)
$$;

create or replace function public.is_active_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and not p.is_suspended)
$$;

-- generic updated_at trigger
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
for each row execute function private.touch_updated_at();

-- Guard: users can never change their own role / suspension / student_id once set
create or replace function private.guard_profile_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- the postgres / service role (no JWT) is trusted
  if (select auth.uid()) is null then return new; end if;
  if new.role is distinct from old.role or new.is_suspended is distinct from old.is_suspended then
    if not public.is_super_admin() and not (public.is_admin() and new.role = old.role) then
      raise exception 'not allowed to change role or suspension' using errcode = '42501';
    end if;
    if new.id = (select auth.uid()) and new.role is distinct from old.role then
      raise exception 'cannot change your own role' using errcode = '42501';
    end if;
  end if;
  if old.student_id is not null and new.student_id is distinct from old.student_id and not public.is_admin() then
    raise exception 'student ID cannot be changed' using errcode = '42501';
  end if;
  if new.email is distinct from old.email and not public.is_admin() then
    new.email := old.email; -- email is synced from auth.users only
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
for each row execute function private.guard_profile_update();

-- New auth user -> profile
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_student text := nullif(trim(new.raw_user_meta_data ->> 'student_id'), '');
  v_name text := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
                               nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
                               split_part(new.email, '@', 1)), 120);
  v_avatar text := left(new.raw_user_meta_data ->> 'avatar_url', 500);
begin
  if v_student is not null then v_student := upper(v_student); end if;
  insert into public.profiles (id, full_name, student_id, email, avatar_url)
  values (new.id, v_name, v_student, new.email, v_avatar);
  insert into public.daily_stats (day, metric, value) values (current_date, 'signups', 1)
  on conflict (day, metric) do update set value = public.daily_stats.value + 1;
  return new;
end $$;

create or replace function private.handle_user_email_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Metrics & monitoring (developer dashboard)
-- ---------------------------------------------------------------------
create table public.daily_stats (
  day date not null,
  metric text not null check (char_length(metric) <= 40),
  value bigint not null default 0,
  primary key (day, metric)
);

create table public.client_errors (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  message text not null check (char_length(message) <= 500),
  stack text check (char_length(stack) <= 2000),
  url text check (char_length(url) <= 300),
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index client_errors_created_idx on public.client_errors (created_at desc);
create index client_errors_user_idx on public.client_errors (user_id);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) <= 60),
  target_table text check (char_length(target_table) <= 60),
  target_id text check (char_length(target_id) <= 60),
  details jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id);

create table public.app_settings (
  key text primary key check (char_length(key) <= 60),
  value jsonb not null,
  is_public boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create index app_settings_updated_by_idx on public.app_settings (updated_by);

create trigger on_auth_user_created after insert on auth.users
for each row execute function private.handle_new_user();
create trigger on_auth_user_email_changed after update of email on auth.users
for each row when (old.email is distinct from new.email)
execute function private.handle_user_email_change();

-- ---------------------------------------------------------------------
-- Content managed by admins
-- ---------------------------------------------------------------------
create table public.news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 160),
  body text not null default '' check (char_length(body) <= 8000),
  category text not null default 'Announcement' check (category in ('Announcement','Events','Update','Academic','Sports','Welfare')),
  image_url text check (char_length(image_url) <= 500),
  pinned boolean not null default false,
  published boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index news_feed_idx on public.news (published, pinned desc, created_at desc);
create index news_created_by_idx on public.news (created_by);
create trigger news_touch before update on public.news for each row execute function private.touch_updated_at();

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 160),
  description text not null default '' check (char_length(description) <= 2000),
  type text not null default 'src' check (type in ('semester','examination','registration','src','holiday','club','other')),
  starts_on date not null,
  ends_on date,
  start_time time,
  location text check (char_length(location) <= 160),
  image_url text check (char_length(image_url) <= 500),
  rsvp_enabled boolean not null default false,
  rsvp_count integer not null default 0,
  capacity integer check (capacity is null or capacity > 0),
  reminder_days smallint not null default 3 check (reminder_days between 0 and 30),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index events_date_idx on public.events (starts_on);
create index events_created_by_idx on public.events (created_by);

create table public.event_rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index event_rsvps_user_idx on public.event_rsvps (user_id);

create table public.executives (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  position text not null check (char_length(position) between 2 and 120),
  caption text not null default '' check (char_length(caption) <= 400),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 25),
  office text check (char_length(office) <= 160),
  department text check (char_length(department) <= 120),
  level text check (char_length(level) <= 20),
  image_url text check (char_length(image_url) <= 500),
  whatsapp text check (char_length(whatsapp) <= 200),
  instagram text check (char_length(instagram) <= 200),
  twitter text check (char_length(twitter) <= 200),
  linkedin text check (char_length(linkedin) <= 200),
  sort_order integer not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index executives_order_idx on public.executives (active, sort_order);

create table public.hostels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  description text not null default '' check (char_length(description) <= 3000),
  gender text not null default 'mixed' check (gender in ('male','female','mixed')),
  price_min integer not null check (price_min >= 0),
  price_max integer check (price_max is null or price_max >= price_min),
  location text check (char_length(location) <= 160),
  distance text check (char_length(distance) <= 80),
  near_campus boolean not null default true,
  highlight text check (char_length(highlight) <= 60),
  highlight_icon text check (char_length(highlight_icon) <= 40),
  amenities text[] not null default '{}' check (cardinality(amenities) <= 20),
  image_url text check (char_length(image_url) <= 500),
  availability text not null default 'available' check (availability in ('available','filling_fast','fully_booked')),
  featured boolean not null default false,
  contact_phone text check (char_length(contact_phone) <= 25),
  contact_whatsapp text check (char_length(contact_whatsapp) <= 200),
  created_at timestamptz not null default now()
);
create index hostels_list_idx on public.hostels (featured desc, name);

create table public.hostel_bookings (
  id uuid primary key default gen_random_uuid(),
  hostel_id uuid not null references public.hostels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  room_type text check (char_length(room_type) <= 60),
  message text check (char_length(message) <= 500),
  phone text check (char_length(phone) <= 25),
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled','waitlisted')),
  admin_note text check (char_length(admin_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index hostel_bookings_one_active on public.hostel_bookings (hostel_id, user_id) where status in ('pending','approved','waitlisted');
create index hostel_bookings_user_idx on public.hostel_bookings (user_id, created_at desc);
create index hostel_bookings_hostel_idx on public.hostel_bookings (hostel_id, status);
create trigger hostel_bookings_touch before update on public.hostel_bookings for each row execute function private.touch_updated_at();

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 160),
  description text not null default '' check (char_length(description) <= 500),
  category text not null check (category in ('constitution','forms','policies','minutes','other')),
  icon text not null default 'description' check (char_length(icon) <= 40),
  file_url text check (char_length(file_url) <= 500),
  file_type text not null default 'PDF' check (char_length(file_type) <= 10),
  file_size text check (char_length(file_size) <= 20),
  doc_date date,
  created_at timestamptz not null default now()
);
create index documents_cat_idx on public.documents (category, created_at desc);

-- Course materials & past questions share one table
create table public.resources (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('material','past_question')),
  title text not null check (char_length(title) between 2 and 160),
  course_code text not null check (char_length(course_code) between 2 and 20),
  course_name text not null check (char_length(course_name) between 2 and 160),
  faculty text not null check (faculty in ('engineering','business','applied_sciences','applied_arts','built_environment')),
  department text check (char_length(department) <= 120),
  level text check (level in ('100','200','300','400','DIP','BTECH','MTECH')),
  semester text check (semester in ('First','Second')),
  category text not null default 'lecture_notes' check (category in ('lecture_notes','slides','textbooks','past_questions','other')),
  file_url text check (char_length(file_url) <= 500),
  file_type text not null default 'PDF' check (char_length(file_type) <= 10),
  file_size text check (char_length(file_size) <= 20),
  year smallint check (year between 1990 and 2100),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index resources_kind_idx on public.resources (kind, faculty, course_code);
create index resources_created_by_idx on public.resources (created_by);
create index resources_search_idx on public.resources using gin ((course_code || ' ' || course_name || ' ' || title) extensions.gin_trgm_ops);

create table public.timetables (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('class','exam')),
  school text not null check (school in ('engineering','business','applied_sciences','applied_arts','built_environment')),
  department_key text not null check (char_length(department_key) <= 60),
  department_name text not null check (char_length(department_name) <= 120),
  level text not null check (char_length(level) <= 20),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  unique (kind, school, department_key, level),
  check (pg_column_size(data) < 60000)
);
create trigger timetables_touch before update on public.timetables for each row execute function private.touch_updated_at();

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 2 and 120),
  category text not null default 'Academic' check (category in ('Academic','Religious','Sports','Arts & Culture','Tech','Social','Professional','Other')),
  description text not null default '' check (char_length(description) <= 1500),
  image_url text check (char_length(image_url) <= 500),
  contact text check (char_length(contact) <= 200),
  meeting_info text check (char_length(meeting_info) <= 200),
  member_count integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.club_members (
  club_id uuid not null references public.clubs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
create index club_members_user_idx on public.club_members (user_id);

create table public.campus_contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  category text not null default 'Office' check (category in ('Emergency','Health','Security','Office','Academic','Welfare')),
  phone text check (char_length(phone) <= 25),
  email text check (char_length(email) <= 254),
  location text check (char_length(location) <= 160),
  hours text check (char_length(hours) <= 80),
  sort_order integer not null default 100
);

-- ---------------------------------------------------------------------
-- Community (student generated)
-- ---------------------------------------------------------------------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1000),
  image_url text check (char_length(image_url) <= 500),
  hashtags text[] not null default '{}' check (cardinality(hashtags) <= 10),
  poll_options text[] check (poll_options is null or cardinality(poll_options) between 2 and 4),
  poll_counts integer[],
  likes_count integer not null default 0,
  comments_count integer not null default 0,
  is_hidden boolean not null default false,
  is_announcement boolean not null default false,
  created_at timestamptz not null default now()
);
create index posts_feed_idx on public.posts (created_at desc) where not is_hidden;
create index posts_author_idx on public.posts (author_id, created_at desc);
create index posts_hashtags_idx on public.posts using gin (hashtags);

create table public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index post_likes_user_idx on public.post_likes (user_id);

create table public.poll_votes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  option_index smallint not null check (option_index between 0 and 3),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index poll_votes_user_idx on public.poll_votes (user_id);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default now()
);
create index comments_post_idx on public.comments (post_id, created_at);
create index comments_author_idx on public.comments (author_id, created_at desc);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  target_type text not null check (target_type in ('post','comment','lost_found','listing')),
  target_id uuid not null,
  reason text not null check (char_length(reason) between 3 and 300),
  status text not null default 'open' check (status in ('open','actioned','dismissed')),
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index reports_status_idx on public.reports (status, created_at desc);

create table public.lost_found (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('lost','found')),
  title text not null check (char_length(title) between 2 and 120),
  category text not null check (category in ('Electronics','Documents','Books','Clothing','Accessories','ID Cards','Other')),
  description text not null check (char_length(description) between 3 and 1000),
  location text not null check (char_length(location) between 2 and 160),
  item_date date not null,
  contact text check (char_length(contact) <= 254),
  image_url text check (char_length(image_url) <= 500),
  status text not null default 'open' check (status in ('open','resolved')),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index lost_found_list_idx on public.lost_found (status, created_at desc) where not is_hidden;
create index lost_found_reporter_idx on public.lost_found (reporter_id);

create table public.marketplace (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  price numeric(10,2) not null check (price >= 0 and price < 1000000),
  category text not null default 'Other' check (category in ('Books','Electronics','Fashion','Hostel Items','Services','Food','Other')),
  condition text not null default 'used' check (condition in ('new','like_new','used')),
  image_url text check (char_length(image_url) <= 500),
  contact text check (char_length(contact) <= 120),
  status text not null default 'available' check (status in ('available','sold')),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index marketplace_list_idx on public.marketplace (status, created_at desc) where not is_hidden;
create index marketplace_seller_idx on public.marketplace (seller_id);

-- ---------------------------------------------------------------------
-- Personal & SRC services
-- ---------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  title text not null check (char_length(title) between 1 and 160),
  course text check (char_length(course) <= 120),
  deadline date,
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  completed boolean not null default false,
  created_at timestamptz not null default now()
);
create index tasks_user_idx on public.tasks (user_id, completed, deadline);

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  category text not null check (category in ('Academic','Hostel','Welfare','Facilities','Security','Finance','Suggestion','Other')),
  subject text not null check (char_length(subject) between 3 and 160),
  message text not null check (char_length(message) between 10 and 3000),
  anonymous boolean not null default false,
  status text not null default 'open' check (status in ('open','in_review','resolved','closed')),
  admin_response text check (char_length(admin_response) <= 2000),
  responded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index feedback_user_idx on public.feedback (user_id, created_at desc);
create index feedback_status_idx on public.feedback (status, created_at desc);
create index feedback_responded_by_idx on public.feedback (responded_by);
create trigger feedback_touch before update on public.feedback for each row execute function private.touch_updated_at();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade, -- NULL = broadcast to everyone
  title text not null check (char_length(title) between 2 and 120),
  body text not null default '' check (char_length(body) <= 500),
  link text check (char_length(link) <= 200),
  icon text not null default 'notifications' check (char_length(icon) <= 40),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_created_idx on public.notifications (created_at desc);
create index notifications_created_by_idx on public.notifications (created_by);

-- ---------------------------------------------------------------------
-- Private config (worker shared secret)
-- ---------------------------------------------------------------------
create table private.config (
  key text primary key,
  value text not null
);
