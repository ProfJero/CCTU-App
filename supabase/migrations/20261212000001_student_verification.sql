-- =====================================================================
-- Student verification (section 2)
--  * profiles get a verification status; @cctu.edu.gh sign-ups are verified
--    automatically once the email is confirmed, everyone else starts unverified
--  * unverified students can browse but cannot post, comment, sell or book
--  * a taken student ID no longer blocks sign-up: it is parked as a
--    "pending_student_id" dispute that an admin resolves
--  * admins and super admins are always treated as verified
-- =====================================================================

alter table public.profiles
  add column verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'rejected')),
  add column verified_at timestamptz,
  add column verified_by uuid references auth.users (id) on delete set null,
  add column verification_note text check (char_length(verification_note) <= 300),
  add column verification_requested_at timestamptz,
  add column id_photo_public_id text check (char_length(id_photo_public_id) <= 300),
  add column id_photo_format text check (id_photo_format ~ '^[a-z0-9]{2,5}$'),
  add column pending_student_id text check (pending_student_id ~ '^[0-9]{8,12}$');

create index profiles_verified_by_idx on public.profiles (verified_by);
create index profiles_verification_queue_idx on public.profiles (verification_requested_at desc nulls last, created_at desc)
  where verification_status <> 'verified';
create index profiles_pending_sid_idx on public.profiles (pending_student_id) where pending_student_id is not null;

-- One student ID format everywhere (form, Worker, database): 8-12 digits.
alter table public.profiles drop constraint if exists profiles_student_id_check;
alter table public.profiles add constraint profiles_student_id_check check (student_id ~ '^[0-9]{8,12}$');

-- Anyone already holding an institutional, confirmed email is verified now.
update public.profiles p set verification_status = 'verified', verified_at = now()
from auth.users u
where u.id = p.id and u.email_confirmed_at is not null
  and (lower(u.email) like '%@cctu.edu.gh' or lower(u.email) like '%.cctu.edu.gh');

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_verified()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select not p.is_suspended and (p.role in ('admin', 'super_admin') or p.verification_status = 'verified')
    from public.profiles p where p.id = (select auth.uid())), false)
$$;

create or replace function private.is_institutional_email(p_email text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(lower(p_email) like '%@cctu.edu.gh' or lower(p_email) like '%.cctu.edu.gh', false)
$$;

-- Confirmed @cctu.edu.gh accounts are verified automatically.
create or replace function private.auto_verify_institutional()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and private.is_institutional_email(new.email) then
    update public.profiles
       set verification_status = 'verified', verified_at = now(), verified_by = null
     where id = new.id and verification_status = 'unverified';
  end if;
  return null;
end $$;
-- fires after on_auth_user_created (triggers run in name order)
create trigger on_auth_user_verified after insert or update of email_confirmed_at, email on auth.users
for each row execute function private.auto_verify_institutional();

-- New auth user -> profile. A malformed or already-taken student ID no longer
-- fails the whole sign-up: a taken one is parked for an admin to resolve.
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_student text := upper(nullif(trim(new.raw_user_meta_data ->> 'student_id'), ''));
  v_name text := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
                               nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
                               split_part(new.email, '@', 1)), 120);
  v_avatar text := left(new.raw_user_meta_data ->> 'avatar_url', 500);
  v_pending text;
begin
  if v_student is not null and v_student !~ '^[0-9]{8,12}$' then v_student := null; end if;
  if v_student is not null and exists (select 1 from public.profiles where student_id = v_student) then
    v_pending := v_student;
    v_student := null;
  end if;
  insert into public.profiles (id, full_name, student_id, pending_student_id, email, avatar_url)
  values (new.id, v_name, v_student, v_pending, new.email, v_avatar);
  insert into public.daily_stats (day, metric, value) values (current_date, 'signups', 1)
  on conflict (day, metric) do update set value = public.daily_stats.value + 1;
  return new;
end $$;

-- Profile guard: also protects the verification columns.
create or replace function private.guard_profile_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- the postgres / service role / auth server (no JWT) is trusted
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
  if (new.verification_status is distinct from old.verification_status
      or new.verified_at is distinct from old.verified_at
      or new.verified_by is distinct from old.verified_by)
     and not public.is_admin()
     -- the only self-service transition: re-applying after a rejection
     and not (old.verification_status = 'rejected' and new.verification_status = 'unverified'
              and new.verified_by is null and new.verified_at is null) then
    raise exception 'verification can only be changed by the SRC' using errcode = '42501';
  end if;
  if new.email is distinct from old.email and not public.is_admin() then
    new.email := old.email; -- email is synced from auth.users only
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Student-facing RPCs
-- ---------------------------------------------------------------------
drop function public.complete_profile(text, text, text, text, text);
create function public.complete_profile(p_student_id text, p_full_name text, p_school text, p_department text, p_level text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid text := upper(nullif(trim(p_student_id), ''));
  v_current text;
  v_result text := 'ok';
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if v_sid is not null and v_sid !~ '^[0-9]{8,12}$' then
    raise exception 'Student ID must be 8 to 12 digits' using errcode = '22023';
  end if;
  select student_id into v_current from public.profiles where id = v_uid;
  if v_current is null and v_sid is not null then
    if exists (select 1 from public.profiles where student_id = v_sid and id <> v_uid) then
      update public.profiles set pending_student_id = v_sid where id = v_uid;
      v_result := 'disputed';
    else
      update public.profiles set student_id = v_sid, pending_student_id = null where id = v_uid;
    end if;
  end if;
  update public.profiles
     set full_name = coalesce(nullif(left(trim(p_full_name), 120), ''), full_name),
         school = p_school, department = p_department, level = p_level
   where id = v_uid;
  return v_result;
end $$;

-- Ask the SRC to verify me, optionally with a photo of my student ID that was
-- uploaded to Cloudinary as an *authenticated* (non-public) asset.
create or replace function public.request_verification(p_photo_public_id text default null, p_photo_format text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_status text;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select verification_status into v_status from public.profiles where id = v_uid;
  if v_status = 'verified' then return; end if;
  if p_photo_public_id is not null
     and p_photo_public_id !~ ('^cctu/verification/' || v_uid::text || '/[A-Za-z0-9_-]{1,120}$') then
    raise exception 'invalid photo reference' using errcode = '22023';
  end if;
  if p_photo_format is not null and p_photo_format !~ '^(jpg|jpeg|png|webp|heic)$' then
    raise exception 'invalid photo format' using errcode = '22023';
  end if;
  if (select verification_requested_at from public.profiles where id = v_uid) > now() - interval '2 minutes' then
    raise exception 'You are doing that too often. Please wait a moment.' using errcode = 'P0001';
  end if;
  update public.profiles
     set verification_requested_at = now(),
         id_photo_public_id = coalesce(p_photo_public_id, id_photo_public_id),
         id_photo_format = case when p_photo_public_id is not null then p_photo_format else id_photo_format end,
         verification_status = case when verification_status = 'rejected' then 'unverified' else verification_status end
   where id = v_uid;
end $$;

-- ---------------------------------------------------------------------
-- Admin RPCs (every decision is written to the audit log)
-- ---------------------------------------------------------------------
create or replace function public.admin_verification_queue(p_filter text default 'pending', p_search text default null,
                                                           p_limit int default 25, p_offset int default 0)
returns table (id uuid, full_name text, email text, student_id text, pending_student_id text, department text, level text,
               verification_status text, verification_note text, verification_requested_at timestamptz, has_photo boolean,
               created_at timestamptz, holder_id uuid, holder_name text, holder_email text, holder_status text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select p.id, p.full_name, p.email, p.student_id, p.pending_student_id, p.department, p.level,
         p.verification_status, p.verification_note, p.verification_requested_at, p.id_photo_public_id is not null,
         p.created_at, h.id, h.full_name, h.email, h.verification_status
  from public.profiles p
  left join public.profiles h on h.student_id = p.pending_student_id
  where p.role = 'student'
    and case coalesce(p_filter, 'pending')
          when 'pending' then p.verification_status = 'unverified'
          when 'disputes' then p.pending_student_id is not null
          when 'rejected' then p.verification_status = 'rejected'
          when 'verified' then p.verification_status = 'verified'
          else true end
    and (p_search is null or p_search = '' or p.full_name ilike '%' || p_search || '%'
         or p.student_id ilike '%' || p_search || '%' or p.pending_student_id ilike '%' || p_search || '%'
         or p.email ilike '%' || p_search || '%')
  order by p.pending_student_id is not null desc, p.verification_requested_at desc nulls last, p.created_at desc
  limit least(p_limit, 100) offset greatest(p_offset, 0);
end $$;

create or replace function public.admin_verify_student(p_user uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_role public.app_role; v_sid text; v_pending text;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select role, student_id, pending_student_id into v_role, v_sid, v_pending from public.profiles where id = p_user;
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;
  if v_role <> 'student' then raise exception 'Staff accounts do not need verification' using errcode = '22023'; end if;
  if p_approve and v_sid is null and v_pending is null then
    raise exception 'This student has not entered a student ID yet' using errcode = '22023';
  end if;
  if p_approve and v_sid is null and v_pending is not null then
    if exists (select 1 from public.profiles where student_id = v_pending) then
      raise exception 'That student ID belongs to another account. Use "Assign ID" to resolve the dispute.' using errcode = '23505';
    end if;
    update public.profiles set student_id = v_pending, pending_student_id = null where id = p_user;
  end if;
  update public.profiles
     set verification_status = case when p_approve then 'verified' else 'rejected' end,
         verified_at = case when p_approve then now() end,
         verified_by = (select auth.uid()),
         verification_note = left(nullif(trim(p_note), ''), 300)
   where id = p_user;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), case when p_approve then 'verify_student' else 'reject_student' end, 'profiles', p_user::text,
          jsonb_build_object('note', left(p_note, 300)));
  insert into public.notifications (user_id, title, body, link, icon)
  values (p_user,
          case when p_approve then 'Your account is verified' else 'Verification not approved' end,
          case when p_approve then 'You can now post, comment, sell and book hostels. Your SRC card is active.'
               else coalesce('Reason: ' || left(p_note, 200), 'Please check your details and apply again.') end,
          '/profile', 'verified_user');
end $$;

-- Resolve a student ID dispute: release the ID from whoever holds it and give
-- it to the right account (which is then verified).
create or replace function public.admin_assign_student_id(p_user uuid, p_student_id text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sid text := upper(trim(p_student_id)); v_holder uuid; v_prev text;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_sid !~ '^[0-9]{8,12}$' then raise exception 'Student ID must be 8 to 12 digits' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'user not found' using errcode = 'P0002'; end if;
  select id into v_holder from public.profiles where student_id = v_sid;
  select student_id into v_prev from public.profiles where id = p_user;
  if v_holder = p_user then return; end if;
  if v_holder is not null then
    if (select role from public.profiles where id = v_holder) <> 'student' and not public.is_super_admin() then
      raise exception 'Only a super admin can take an ID from a staff account' using errcode = '42501';
    end if;
    update public.profiles
       set student_id = null, pending_student_id = null,
           verification_status = case when role = 'student' then 'unverified' else verification_status end,
           verified_at = case when role = 'student' then null else verified_at end,
           verified_by = case when role = 'student' then null else verified_by end
     where id = v_holder;
    insert into public.notifications (user_id, title, body, link, icon)
    values (v_holder, 'Your student ID was removed',
            'The SRC found that student ID ' || v_sid || ' belongs to another student. Please enter your own student ID.',
            '/onboarding', 'warning');
  end if;
  update public.profiles
     set student_id = v_sid, pending_student_id = null,
         verification_status = case when role = 'student' then 'verified' else verification_status end,
         verified_at = now(), verified_by = (select auth.uid())
   where id = p_user;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), 'assign_student_id', 'profiles', p_user::text,
          jsonb_build_object('student_id', v_sid, 'released_from', v_holder, 'previous_id', v_prev, 'note', left(p_note, 300)));
  insert into public.notifications (user_id, title, body, link, icon)
  values (p_user, 'Student ID confirmed', 'The SRC confirmed student ID ' || v_sid || ' for your account.', '/profile', 'verified_user');
end $$;

-- Used by the Worker (with the admin's own token) to build a short-lived signed
-- link to the private ID photo.
create or replace function public.admin_verification_photo(p_user uuid)
returns table (public_id text, format text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select p.id_photo_public_id, coalesce(p.id_photo_format, 'jpg') from public.profiles p
               where p.id = p_user and p.id_photo_public_id is not null;
end $$;

-- admin user list + overview now include verification
drop function public.admin_list_users(text, int, int);
create function public.admin_list_users(p_search text default null, p_limit int default 25, p_offset int default 0)
returns table (id uuid, full_name text, student_id text, email text, phone text, department text, level text,
               role public.app_role, is_suspended boolean, verification_status text, created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select p.id, p.full_name, p.student_id, p.email, p.phone, p.department, p.level, p.role, p.is_suspended,
         p.verification_status, p.created_at, u.last_sign_in_at
  from public.profiles p join auth.users u on u.id = p.id
  where p_search is null or p_search = ''
     or p.full_name ilike '%' || p_search || '%' or p.student_id ilike '%' || p_search || '%' or p.email ilike '%' || p_search || '%'
  order by p.created_at desc
  limit least(p_limit, 100) offset greatest(p_offset, 0);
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
    'open_lost_found', (select count(*) from public.lost_found where status = 'open'),
    'pending_verification', (select count(*) from public.profiles where role = 'student' and verification_status = 'unverified'),
    'id_disputes', (select count(*) from public.profiles where pending_student_id is not null)
  );
end $$;

-- Worker student-ID login: same 8-12 digit format
create or replace function public.worker_login_email(p_student_id text, p_key text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_hash text; v_email text;
begin
  select value into v_hash from private.config where key = 'worker_key_sha256';
  if v_hash is null or p_key is null
     or encode(extensions.digest(p_key, 'sha256'), 'hex') <> v_hash then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_student_id !~ '^\s*[0-9]{8,12}\s*$' then return null; end if;
  select email into v_email from public.profiles where student_id = trim(p_student_id) and not is_suspended;
  return v_email;
end $$;

-- ---------------------------------------------------------------------
-- Enforce verification in RLS: unverified students can browse only
-- ---------------------------------------------------------------------
drop policy posts_insert on public.posts;
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = (select auth.uid()) and (select public.is_verified()));

drop policy comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()) and (select public.is_verified())
              and exists (select 1 from public.posts p where p.id = post_id and not p.is_hidden));

drop policy mk_insert on public.marketplace;
create policy mk_insert on public.marketplace for insert to authenticated
  with check (seller_id = (select auth.uid()) and (select public.is_verified()));

drop policy bookings_insert on public.hostel_bookings;
create policy bookings_insert on public.hostel_bookings for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending' and (select public.is_verified()));

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke execute on function public.is_verified(), public.complete_profile(text, text, text, text, text),
  public.request_verification(text, text), public.admin_verification_queue(text, text, int, int),
  public.admin_verify_student(uuid, boolean, text), public.admin_assign_student_id(uuid, text, text),
  public.admin_verification_photo(uuid), public.admin_list_users(text, int, int) from public, anon;
revoke execute on function private.is_institutional_email(text), private.auto_verify_institutional() from public, anon, authenticated;
grant execute on function public.is_verified(), public.complete_profile(text, text, text, text, text),
  public.request_verification(text, text), public.admin_verification_queue(text, text, int, int),
  public.admin_verify_student(uuid, boolean, text), public.admin_assign_student_id(uuid, text, text),
  public.admin_verification_photo(uuid), public.admin_list_users(text, int, int) to authenticated;
-- evaluated inside policies
grant execute on function public.is_verified() to anon;
