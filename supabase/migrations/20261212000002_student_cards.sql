-- =====================================================================
-- SRC card QR codes (section 3)
--  * each student has one card row with a random, unguessable code
--  * the QR encodes https://cctu.pages.dev/c/<code>
--  * the student chooses: their public card page (default) or one direct link
--  * links are https-only, length-capped and validated here, not just in the UI
--  * only verified students (and staff) get a working card
--  * signed-in admins always get the verification view
-- =====================================================================

-- https only, a real host name (no IP literals, no credentials), no spaces/quotes
create or replace function private.is_safe_https(p_url text)
returns boolean language sql immutable set search_path = '' as $$
  select p_url is not null
     and char_length(p_url) between 12 and 300
     and p_url ~ '^https://[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}(:[0-9]{2,5})?([/?#][^[:space:]<>"''`\\]*)?$'
$$;

create or replace function private.valid_card_links(p_links jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare v jsonb;
begin
  if jsonb_typeof(p_links) <> 'array' or jsonb_array_length(p_links) > 5 then return false; end if;
  for v in select * from jsonb_array_elements(p_links) loop
    if jsonb_typeof(v) <> 'object'
       or (select count(*) from jsonb_object_keys(v) k where k not in ('kind', 'url', 'label')) > 0
       or coalesce(v ->> 'kind', '') not in ('website','portfolio','instagram','tiktok','x','linkedin','whatsapp',
                                              'facebook','youtube','github','snapchat','telegram','other')
       or not private.is_safe_https(v ->> 'url')
       or char_length(coalesce(v ->> 'label', '')) > 40 then
      return false;
    end if;
  end loop;
  return true;
end $$;

create or replace function private.new_card_code()
returns text language sql volatile set search_path = '' as $$
  -- 18 random bytes -> 24 url-safe characters (144 bits)
  select translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_')
$$;

create table public.student_cards (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code text not null unique check (code ~ '^[A-Za-z0-9_-]{20,40}$'),
  mode text not null default 'page' check (mode in ('page', 'link')),
  target_url text,
  links jsonb not null default '[]'::jsonb,
  show_phone boolean not null default false,
  show_whatsapp boolean not null default false,
  whatsapp text check (whatsapp ~ '^\+?[0-9]{9,15}$'),
  links_disabled boolean not null default false,
  disabled_reason text check (char_length(disabled_reason) <= 200),
  rotated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (mode = 'page' or target_url is not null)
);
create trigger student_cards_touch before update on public.student_cards
for each row execute function private.touch_updated_at();

-- Validation + admin-only columns (runs for every insert/update, whoever calls)
create or replace function private.guard_student_card()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.target_url is not null and not private.is_safe_https(new.target_url) then
    raise exception 'Links must start with https:// and be a valid web address' using errcode = '22023';
  end if;
  if not private.valid_card_links(new.links) then
    raise exception 'Up to 5 https:// links are allowed' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (select auth.uid()) is not null and not public.is_admin() then
    new.links_disabled := old.links_disabled;
    new.disabled_reason := old.disabled_reason;
    new.code := old.code;
    new.user_id := old.user_id;
  end if;
  return new;
end $$;
create trigger student_cards_guard before insert or update on public.student_cards
for each row execute function private.guard_student_card();

alter table public.student_cards enable row level security;
revoke all on public.student_cards from anon, authenticated;
grant select on public.student_cards to authenticated;
grant update (mode, target_url, links, show_phone, show_whatsapp, whatsapp) on public.student_cards to authenticated;
create policy cards_read on public.student_cards for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy cards_update_own on public.student_cards for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Card reports (anyone, through the Worker which rate-limits by IP)
create table public.card_reports (
  id uuid primary key default gen_random_uuid(),
  card_user_id uuid not null references auth.users (id) on delete cascade,
  reporter_id uuid references auth.users (id) on delete set null,
  source_hash text not null check (char_length(source_hash) <= 64),
  reason text not null check (char_length(reason) between 3 and 300),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now()
);
create index card_reports_status_idx on public.card_reports (status, created_at desc);
create index card_reports_card_idx on public.card_reports (card_user_id);
create index card_reports_reporter_idx on public.card_reports (reporter_id);
create unique index card_reports_once_idx on public.card_reports (card_user_id, source_hash) where status = 'open';
alter table public.card_reports enable row level security;
revoke all on public.card_reports from anon, authenticated;
grant select on public.card_reports to authenticated;
grant update (status) on public.card_reports to authenticated;
create policy card_reports_read on public.card_reports for select to authenticated using ((select public.is_admin()));
create policy card_reports_update on public.card_reports for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ---------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------
-- My card (created on first use). Returns the row plus whether it is active.
create or replace function public.get_my_card()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v public.student_cards;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into v from public.student_cards where user_id = v_uid;
  if not found then
    insert into public.student_cards (user_id, code) values (v_uid, private.new_card_code())
    on conflict (user_id) do nothing;
    select * into v from public.student_cards where user_id = v_uid;
  end if;
  return to_jsonb(v) || jsonb_build_object('active', public.is_verified());
end $$;

-- Lost card: issue a new code; the old QR stops working immediately.
create or replace function public.rotate_card_code()
returns text language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_code text := private.new_card_code();
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if (select rotated_at from public.student_cards where user_id = v_uid) > now() - interval '1 minute' then
    raise exception 'You are doing that too often. Please wait a moment.' using errcode = 'P0001';
  end if;
  update public.student_cards set code = v_code, rotated_at = now() where user_id = v_uid;
  if not found then
    insert into public.student_cards (user_id, code, rotated_at) values (v_uid, v_code, now());
  end if;
  return v_code;
end $$;

-- Public QR lookup (anon allowed). Never exposes student ID, email or phone to
-- the public; staff who are signed in get the verification view instead.
create or replace function public.card_lookup(p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.student_cards;
  p public.profiles;
  v_active boolean;
  v_out jsonb;
begin
  if p_code is null or p_code !~ '^[A-Za-z0-9_-]{20,40}$' then return jsonb_build_object('status', 'not_found'); end if;
  select * into c from public.student_cards where code = p_code;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into p from public.profiles where id = c.user_id;
  v_active := not p.is_suspended and (p.role in ('admin', 'super_admin') or p.verification_status = 'verified');

  if public.is_admin() then
    return jsonb_build_object(
      'status', case when v_active then 'active' else 'pending' end,
      'viewer', 'staff',
      'full_name', p.full_name, 'avatar_url', p.avatar_url, 'department', p.department, 'level', p.level,
      'school', p.school, 'student_id', p.student_id, 'verification_status', p.verification_status,
      'role', p.role, 'suspended', p.is_suspended, 'card_active', v_active, 'links_disabled', c.links_disabled,
      'member_since', p.created_at, 'verified_at', p.verified_at);
  end if;

  if not v_active then return jsonb_build_object('status', 'pending'); end if;

  v_out := jsonb_build_object(
    'status', 'active', 'viewer', 'public',
    'full_name', p.full_name, 'avatar_url', p.avatar_url, 'department', p.department, 'level', p.level,
    'school', p.school, 'verified', true, 'links_disabled', c.links_disabled);
  if not c.links_disabled then
    v_out := v_out || jsonb_build_object('mode', c.mode, 'links', c.links,
      'target_url', case when c.mode = 'link' then c.target_url end,
      'phone', case when c.show_phone then p.phone end,
      'whatsapp', case when c.show_whatsapp then coalesce(c.whatsapp, p.phone) end);
  end if;
  return v_out;
end $$;

-- Called by the Worker only (shared key), so anonymous reports can be
-- rate-limited per IP before they reach the database.
create or replace function public.worker_report_card(p_key text, p_code text, p_reason text, p_source text, p_reporter uuid default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_hash text; v_user uuid;
begin
  select value into v_hash from private.config where key = 'worker_key_sha256';
  if v_hash is null or p_key is null or encode(extensions.digest(p_key, 'sha256'), 'hex') <> v_hash then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select user_id into v_user from public.student_cards where code = p_code;
  if v_user is null then return 'not_found'; end if;
  insert into public.card_reports (card_user_id, reporter_id, source_hash, reason)
  values (v_user, p_reporter, left(p_source, 64), left(trim(p_reason), 300))
  on conflict (card_user_id, source_hash) where status = 'open' do nothing;
  return 'ok';
end $$;

create or replace function public.admin_list_card_reports(p_status text default 'open', p_limit int default 50)
returns table (id uuid, card_user_id uuid, full_name text, student_id text, reason text, status text,
               links_disabled boolean, links jsonb, target_url text, mode text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select r.id, r.card_user_id, p.full_name, p.student_id, r.reason, r.status, c.links_disabled, c.links, c.target_url, c.mode, r.created_at
  from public.card_reports r
  join public.profiles p on p.id = r.card_user_id
  left join public.student_cards c on c.user_id = r.card_user_id
  where p_status is null or r.status = p_status
  order by r.created_at desc limit least(p_limit, 100);
end $$;

create or replace function public.admin_set_card_links(p_user uuid, p_disabled boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.student_cards set links_disabled = p_disabled,
         disabled_reason = case when p_disabled then left(nullif(trim(p_reason), ''), 200) end
   where user_id = p_user;
  if not found then raise exception 'card not found' using errcode = 'P0002'; end if;
  if p_disabled then
    update public.card_reports set status = 'actioned' where card_user_id = p_user and status = 'open';
  end if;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), case when p_disabled then 'disable_card_links' else 'enable_card_links' end,
          'student_cards', p_user::text, jsonb_build_object('reason', left(p_reason, 200)));
  if p_disabled then
    insert into public.notifications (user_id, title, body, link, icon)
    values (p_user, 'Your card links were disabled', coalesce('Reason: ' || left(p_reason, 200), 'Contact the SRC for details.'),
            '/profile', 'warning');
  end if;
end $$;

-- Reports already handled are cleaned up with the others
select cron.alter_job(jobid, command := command || E'\n  delete from public.card_reports where status <> ''open'' and created_at < now() - interval ''90 days'';')
from cron.job where jobname = 'cctu-retention';

-- Grants
revoke execute on function private.is_safe_https(text), private.valid_card_links(jsonb), private.new_card_code(),
  private.guard_student_card() from public, anon, authenticated;
revoke execute on function public.get_my_card(), public.rotate_card_code(), public.card_lookup(text),
  public.worker_report_card(text, text, text, text, uuid), public.admin_list_card_reports(text, int),
  public.admin_set_card_links(uuid, boolean, text) from public, anon;
grant execute on function public.get_my_card(), public.rotate_card_code(), public.card_lookup(text),
  public.admin_list_card_reports(text, int), public.admin_set_card_links(uuid, boolean, text) to authenticated;
grant execute on function public.card_lookup(text), public.worker_report_card(text, text, text, text, uuid) to anon;
