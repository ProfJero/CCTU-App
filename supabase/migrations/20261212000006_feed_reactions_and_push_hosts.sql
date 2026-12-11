-- Social Hub speed (section 10): one round trip for "which of these posts did
-- I like / vote on" instead of two queries per page.
create or replace function public.my_reactions(p_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'likes', coalesce((select jsonb_agg(l.post_id) from public.post_likes l
                       where l.user_id = (select auth.uid()) and l.post_id = any (p_ids[1:50])), '[]'::jsonb),
    'votes', coalesce((select jsonb_object_agg(v.post_id, v.option_index) from public.poll_votes v
                       where v.user_id = (select auth.uid()) and v.post_id = any (p_ids[1:50])), '{}'::jsonb))
$$;
revoke execute on function public.my_reactions(uuid[]) from public, anon;
grant execute on function public.my_reactions(uuid[]) to authenticated;

-- Push subscriptions must point at a real browser push service (the Worker
-- checks this too): no arbitrary URLs for the Worker to POST to.
create or replace function private.is_push_endpoint(p_endpoint text)
returns boolean language sql immutable set search_path = '' as $$
  select p_endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com)/'
$$;
revoke execute on function private.is_push_endpoint(text) from public, anon, authenticated;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if char_length(p_endpoint) > 1000 or not private.is_push_endpoint(p_endpoint) then
    raise exception 'This browser''s push service is not supported' using errcode = '22023';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  delete from public.push_subscriptions where id in (
    select id from public.push_subscriptions where user_id = v_uid order by created_at desc offset 9);
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300));
end $$;
