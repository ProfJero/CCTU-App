-- Section 9: admins can unpublish events, hostels and documents (news already has `published`).
-- Hidden rows stay visible to admins so they can be edited and re-published.
alter table public.events add column if not exists published boolean not null default true;
alter table public.hostels add column if not exists published boolean not null default true;
alter table public.documents add column if not exists published boolean not null default true;

drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated using (published or (select public.is_admin()));
drop policy if exists hostels_read on public.hostels;
create policy hostels_read on public.hostels for select to authenticated using (published or (select public.is_admin()));
drop policy if exists documents_read on public.documents;
create policy documents_read on public.documents for select to authenticated using (published or (select public.is_admin()));

-- harmless if table-wide grants already exist; needed if the tables use column grants
grant select, insert (published), update (published) on public.events, public.hostels, public.documents to authenticated;
