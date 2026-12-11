-- one SELECT policy per role/action (performance advisor)
drop policy settings_write on public.app_settings;
create policy settings_insert on public.app_settings for insert to authenticated with check ((select public.is_super_admin()));
create policy settings_update on public.app_settings for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy settings_delete on public.app_settings for delete to authenticated using ((select public.is_super_admin()));

-- The Worker's shared key is stored only as a SHA-256 hash and is NOT committed:
--   insert into private.config (key, value) values ('worker_key_sha256', '<sha256 of WORKER_DB_KEY>')
--   on conflict (key) do update set value = excluded.value;
