-- Admin › Hostel requests failed with "permission denied for table profiles":
-- the page embedded profiles.student_id, which signed-in users cannot read
-- directly (column privileges). Serve the list through an admin-only function.
create or replace function public.admin_list_bookings(p_status text default 'pending', p_limit integer default 100)
returns table (
  id uuid, hostel_id uuid, hostel_name text, user_id uuid, full_name text, student_id text,
  room_type text, message text, phone text, status text, admin_note text, created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select b.id, b.hostel_id, h.name, b.user_id, p.full_name, p.student_id,
         b.room_type, b.message, b.phone, b.status, b.admin_note, b.created_at
  from public.hostel_bookings b
  left join public.hostels h on h.id = b.hostel_id
  left join public.profiles p on p.id = b.user_id
  where p_status is null or p_status = 'all' or b.status = p_status
  order by b.created_at desc
  limit least(greatest(p_limit, 1), 200);
end $$;

revoke all on function public.admin_list_bookings(text, integer) from public, anon;
grant execute on function public.admin_list_bookings(text, integer) to authenticated;
