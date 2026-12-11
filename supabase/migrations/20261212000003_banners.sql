-- =====================================================================
-- Home page slideshow (section 4): admin-managed, scheduled banners
-- =====================================================================
create table public.banners (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 100),
  subtitle text check (char_length(subtitle) <= 200),
  image_url text check (char_length(image_url) <= 500
    and image_url ~ '^(https://res\.cloudinary\.com/[A-Za-z0-9_-]+/image/upload/|/images/)[A-Za-z0-9/_.,-]+$'),
  alt_text text check (char_length(alt_text) <= 200),
  link_url text check (char_length(link_url) <= 300),
  cta_label text check (char_length(cta_label) <= 30),
  starts_at timestamptz,
  ends_at timestamptz,
  sort_order integer not null default 100,
  active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index banners_live_idx on public.banners (sort_order, created_at) where active;
create index banners_created_by_idx on public.banners (created_by);
create trigger banners_touch before update on public.banners for each row execute function private.touch_updated_at();
create trigger banners_audit after insert or update or delete on public.banners for each row execute function private.audit_change();

-- link_url: an internal path ("/events") or a safe https link
create or replace function private.guard_banner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.link_url is not null and not (new.link_url ~ '^/[A-Za-z0-9/_?=&.#-]{0,200}$' and new.link_url !~ '^//')
     and not private.is_safe_https(new.link_url) then
    raise exception 'Link must be an internal path like /events or an https:// address' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger banners_guard before insert or update on public.banners for each row execute function private.guard_banner();
revoke execute on function private.guard_banner() from public, anon, authenticated;

alter table public.banners enable row level security;
revoke all on public.banners from anon, authenticated;
grant select, insert, update, delete on public.banners to authenticated;
create policy banners_read on public.banners for select to authenticated
  using ((active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
         or (select public.is_admin()));
create policy banners_insert on public.banners for insert to authenticated with check ((select public.is_admin()));
create policy banners_update on public.banners for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy banners_delete on public.banners for delete to authenticated using ((select public.is_admin()));

-- Default first slide: the official CCTU @ 40 logo (file: public/images/cctu-40-logo.webp).
-- Until that file exists the slideshow shows a branded fallback instead of a broken image.
insert into public.banners (title, subtitle, image_url, alt_text, sort_order, created_by)
values ('Celebrating 40 Years of Academic Excellence', 'CCTU @ 40 · 1984 – 2024', '/images/cctu-40-logo.webp',
        'CCTU @ 40 anniversary logo', 1, null);

-- The old single static banner setting is replaced by this table.
delete from public.app_settings where key = 'banner';
