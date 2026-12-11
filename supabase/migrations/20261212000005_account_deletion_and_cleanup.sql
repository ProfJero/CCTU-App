-- =====================================================================
-- Account deletion (section 10) + content clean-up (section 9)
-- =====================================================================

-- Delete my account. Called by the cctu-api Worker after it has removed the
-- user's Cloudinary uploads. Deleting the auth user cascades to the profile,
-- posts (with their comments and likes), comments, likes, votes, listings,
-- Lost & Found reports, tasks, RSVPs, club memberships, bookings, SRC Voice
-- submissions, notifications, push subscriptions and the SRC card.
-- Audit-log entries keep their row but lose the link to the person (set null).
create or replace function public.delete_my_account(p_confirm text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_confirm is distinct from 'DELETE' then
    raise exception 'Type DELETE to confirm' using errcode = '22023';
  end if;
  if (select role from public.profiles where id = v_uid) = 'super_admin'
     and (select count(*) from public.profiles where role = 'super_admin' and not is_suspended) <= 1 then
    raise exception 'You are the only super admin. Make someone else a super admin before deleting this account.' using errcode = 'P0001';
  end if;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (null, 'delete_account', 'profiles', v_uid::text, null);
  delete from auth.users where id = v_uid;
end $$;
revoke execute on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

-- Executives: the starter rows were invented people with made-up phone
-- numbers, WhatsApp links and stock photos. Strip the contact details and
-- photos and hide them until an admin adds the real SRC executives.
update public.executives
   set phone = null, whatsapp = null, image_url = null, email = null, active = false
 where image_url like 'https://images.unsplash.com/%' or whatsapp like 'https://wa.me/23324%';

-- Trending hashtags: real posts only, and only once there is enough activity.
create or replace function public.trending_hashtags(p_limit int default 8)
returns table (tag text, uses bigint)
language sql stable security definer set search_path = '' as $$
  with recent as (
    select hashtags from public.posts
    where created_at > now() - interval '14 days' and not is_hidden and not is_announcement
  )
  select t, count(*) from recent, unnest(hashtags) t
  where (select count(*) from recent) >= 5
  group by t having count(*) >= 2
  order by 2 desc, 1 limit least(p_limit, 20)
$$;
