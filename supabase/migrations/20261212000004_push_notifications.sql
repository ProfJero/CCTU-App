-- =====================================================================
-- Web Push (section 8)
--  * push_subscriptions: one row per browser/device, owner-only
--  * per-category preferences on profiles.notify_prefs
--  * push_outbox: personal pushes queued by triggers / cron, sent in small
--    batches by the cctu-api Worker's cron trigger (keeps every Worker run
--    under the free plan's 50-subrequest limit)
--  * admin broadcasts are sent page-by-page from /admin through the Worker,
--    rate-limited here and logged in the audit log
-- =====================================================================

alter table public.profiles
  add column notify_prefs jsonb not null
    default '{"announcements": true, "events": true, "voice": true, "social": true, "market": true, "tasks": true}'::jsonb
    check (jsonb_typeof(notify_prefs) = 'object' and char_length(notify_prefs::text) <= 400);
grant update (notify_prefs) on public.profiles to authenticated;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint ~ '^https://'),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
create policy push_read_own on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy push_delete_own on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

create table public.push_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in ('announcements','events','voice','social','market','tasks','account')),
  title text not null check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 300),
  link text check (char_length(link) <= 200 and link ~ '^/'),
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);
create index push_outbox_pending_idx on public.push_outbox (id) where claimed_at is null;
create index push_outbox_user_idx on public.push_outbox (user_id);
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;

-- Queue a push only when the user has a device subscribed and the category is on.
create or replace function private.queue_push(p_user uuid, p_category text, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.push_outbox (user_id, category, title, body, link)
  select p.id, p_category, left(p_title, 120), left(coalesce(p_body, ''), 300), p_link
  from public.profiles p
  where p.id = p_user and not p.is_suspended
    and (p_category = 'account' or coalesce((p.notify_prefs ->> p_category)::boolean, true))
    and exists (select 1 from public.push_subscriptions s where s.user_id = p.id);
$$;

-- Personal in-app notifications (booking decisions, SRC Voice replies,
-- verification, card changes) are also pushed.
create or replace function private.push_on_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null then
    perform private.queue_push(new.user_id,
      case when new.link like '/voice%' then 'voice' when new.link like '/hostels%' then 'market' else 'account' end,
      new.title, new.body, coalesce(new.link, '/home'));
  end if;
  return null;
end $$;
create trigger notifications_push after insert on public.notifications
for each row execute function private.push_on_notification();

create or replace function private.push_on_comment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author uuid; v_name text;
begin
  select author_id into v_author from public.posts where id = new.post_id;
  if v_author is not null and v_author <> new.author_id then
    select split_part(full_name, ' ', 1) into v_name from public.profiles where id = new.author_id;
    perform private.queue_push(v_author, 'social', coalesce(v_name, 'Someone') || ' commented on your post',
                               left(new.content, 120), '/post/' || new.post_id);
  end if;
  return null;
end $$;
create trigger comments_push after insert on public.comments
for each row execute function private.push_on_comment();

-- Likes: only at milestones so a popular post doesn't spam its author.
create or replace function private.push_on_like()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author uuid; v_likes int;
begin
  select author_id, likes_count into v_author, v_likes from public.posts where id = new.post_id;
  if v_author is not null and v_author <> new.user_id and v_likes in (1, 5, 10, 25, 50, 100, 250, 500, 1000) then
    perform private.queue_push(v_author, 'social',
      case when v_likes = 1 then 'Someone liked your post' else 'Your post has ' || v_likes || ' likes' end,
      'See it in the Social Hub', '/post/' || new.post_id);
  end if;
  return null;
end $$;
-- runs after post_likes_count (name order), so likes_count is already updated
create trigger post_likes_push after insert on public.post_likes
for each row execute function private.push_on_like();

create or replace function private.push_on_moderation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_hidden and not old.is_hidden then
    perform private.queue_push(
      coalesce(to_jsonb(new) ->> 'seller_id', to_jsonb(new) ->> 'reporter_id')::uuid, 'market',
      case when tg_table_name = 'marketplace' then 'Your listing was hidden' else 'Your Lost & Found report was hidden' end,
      left(new.title, 100) || ' was hidden by the SRC after a review.',
      case when tg_table_name = 'marketplace' then '/community/marketplace' else '/community/lost-found' end);
  end if;
  return null;
end $$;
create trigger marketplace_push after update of is_hidden on public.marketplace
for each row execute function private.push_on_moderation();
create trigger lost_found_push after update of is_hidden on public.lost_found
for each row execute function private.push_on_moderation();

-- Reminders: events 24 h before (for people who are "Going"), tasks due tomorrow.
create or replace function private.queue_reminders(p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'events' then
    insert into public.push_outbox (user_id, category, title, body, link)
    select r.user_id, 'events', 'Tomorrow: ' || left(e.title, 100),
           coalesce(to_char(e.start_time, 'HH24:MI') || ' · ', '') || coalesce(e.location, 'Tap for details'), '/events'
    from public.event_rsvps r
    join public.events e on e.id = r.event_id
    join public.profiles p on p.id = r.user_id
    where ((e.starts_on + coalesce(e.start_time, time '09:00')) at time zone 'Africa/Accra') >= now() + interval '23 hours'
      and ((e.starts_on + coalesce(e.start_time, time '09:00')) at time zone 'Africa/Accra') < now() + interval '24 hours'
      and not p.is_suspended and coalesce((p.notify_prefs ->> 'events')::boolean, true)
      and exists (select 1 from public.push_subscriptions s where s.user_id = r.user_id);
  elsif p_kind = 'tasks' then
    insert into public.push_outbox (user_id, category, title, body, link)
    select t.user_id, 'tasks',
           case when count(*) = 1 then 'Due tomorrow: ' || left(min(t.title), 100) else count(*) || ' tasks are due tomorrow' end,
           'Open your Toolkit to stay on track.', '/toolkit'
    from public.tasks t
    join public.profiles p on p.id = t.user_id
    where not t.completed and t.deadline = (now() at time zone 'Africa/Accra')::date + 1
      and not p.is_suspended and coalesce((p.notify_prefs ->> 'tasks')::boolean, true)
      and exists (select 1 from public.push_subscriptions s where s.user_id = t.user_id)
    group by t.user_id;
  end if;
end $$;

select cron.schedule('cctu-event-reminders', '5 * * * *', $$select private.queue_reminders('events')$$);
select cron.schedule('cctu-task-reminders', '0 7 * * *', $$select private.queue_reminders('tasks')$$);
select cron.alter_job(jobid, command := command || E'\n  delete from public.push_outbox where created_at < now() - interval ''2 days'';')
from cron.job where jobname = 'cctu-retention';

-- ---------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 then
    raise exception 'invalid push endpoint' using errcode = '22023';
  end if;
  -- the same browser may have been used by another account before
  delete from public.push_subscriptions where endpoint = p_endpoint;
  -- keep at most 10 devices per person
  delete from public.push_subscriptions where id in (
    select id from public.push_subscriptions where user_id = v_uid order by created_at desc offset 9);
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300));
end $$;

create or replace function private.check_worker_key(p_key text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_hash text;
begin
  select value into v_hash from private.config where key = 'worker_key_sha256';
  if v_hash is null or p_key is null or encode(extensions.digest(p_key, 'sha256'), 'hex') <> v_hash then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

-- Worker cron: claim queued pushes, at most p_max device deliveries per run.
create or replace function public.worker_claim_push(p_key text, p_max int default 40)
returns table (outbox_id bigint, endpoint text, p256dh text, auth text, title text, body text, link text, category text)
language plpgsql security definer set search_path = '' as $$
declare r record; v_total int := 0; v_n int;
begin
  perform private.check_worker_key(p_key);
  for r in select o.* from public.push_outbox o where o.claimed_at is null order by o.id limit 200 for update skip locked loop
    select count(*) into v_n from public.push_subscriptions s where s.user_id = r.user_id;
    exit when v_total > 0 and v_total + v_n > least(p_max, 45);
    update public.push_outbox set claimed_at = now() where id = r.id;
    v_total := v_total + v_n;
    return query select r.id, s.endpoint, s.p256dh, s.auth, r.title, r.body, r.link, r.category
                 from public.push_subscriptions s where s.user_id = r.user_id limit 10;
  end loop;
end $$;

create or replace function public.worker_push_result(p_key text, p_ok text[], p_gone text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_worker_key(p_key);
  delete from public.push_subscriptions where endpoint = any (coalesce(p_gone, '{}'));
  update public.push_subscriptions set last_used_at = now() where endpoint = any (coalesce(p_ok, '{}'));
end $$;

-- Admin broadcast: start (rate-limited + audited), page through targets, record progress.
create or replace function public.admin_start_push_broadcast(p_title text, p_body text, p_link text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(trim(coalesce(p_title, ''))) < 2 or char_length(p_title) > 120 or char_length(coalesce(p_body, '')) > 300 then
    raise exception 'Title (2-120) and message (max 300) are required' using errcode = '22023';
  end if;
  if p_link is not null and (p_link !~ '^/' or p_link ~ '^//') then
    raise exception 'Link must be a path inside the app, like /events' using errcode = '22023';
  end if;
  if (select count(*) from public.audit_log where action = 'push_broadcast' and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Push limit reached: at most 5 broadcasts per hour.' using errcode = 'P0001';
  end if;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), 'push_broadcast', 'push_subscriptions', null,
          jsonb_build_object('title', left(p_title, 120), 'body', left(p_body, 300), 'link', p_link, 'sent', 0, 'failed', 0))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_push_targets(p_broadcast bigint, p_after uuid default null, p_limit int default 40)
returns table (id uuid, endpoint text, p256dh text, auth text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.audit_log a where a.id = p_broadcast and a.action = 'push_broadcast'
                 and a.actor_id = (select auth.uid()) and a.created_at > now() - interval '30 minutes') then
    raise exception 'Start a new broadcast first' using errcode = '42501';
  end if;
  return query
  select s.id, s.endpoint, s.p256dh, s.auth
  from public.push_subscriptions s join public.profiles p on p.id = s.user_id
  where (p_after is null or s.id > p_after) and not p.is_suspended
    and coalesce((p.notify_prefs ->> 'announcements')::boolean, true)
  order by s.id limit least(greatest(p_limit, 1), 45);
end $$;

create or replace function public.admin_push_progress(p_broadcast bigint, p_sent int, p_failed int, p_gone text[], p_ok text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.audit_log
     set details = details || jsonb_build_object('sent', coalesce((details ->> 'sent')::int, 0) + greatest(p_sent, 0),
                                                 'failed', coalesce((details ->> 'failed')::int, 0) + greatest(p_failed, 0))
   where id = p_broadcast and action = 'push_broadcast' and actor_id = (select auth.uid());
  delete from public.push_subscriptions where endpoint = any (coalesce(p_gone, '{}'));
  update public.push_subscriptions set last_used_at = now() where endpoint = any (coalesce(p_ok, '{}'));
end $$;

-- Grants
revoke execute on function private.queue_push(uuid, text, text, text, text), private.push_on_notification(),
  private.push_on_comment(), private.push_on_like(), private.push_on_moderation(), private.queue_reminders(text),
  private.check_worker_key(text) from public, anon, authenticated;
revoke execute on function public.save_push_subscription(text, text, text, text), public.worker_claim_push(text, int),
  public.worker_push_result(text, text[], text[]), public.admin_start_push_broadcast(text, text, text),
  public.admin_push_targets(bigint, uuid, int), public.admin_push_progress(bigint, int, int, text[], text[]) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text), public.admin_start_push_broadcast(text, text, text),
  public.admin_push_targets(bigint, uuid, int), public.admin_push_progress(bigint, int, int, text[], text[]) to authenticated;
grant execute on function public.worker_claim_push(text, int), public.worker_push_result(text, text[], text[]) to anon;
