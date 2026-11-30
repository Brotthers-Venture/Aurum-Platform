-- Sign-in and status (Phase 0, 30 Nov 2026)
--
-- 1. Nobody signs up on their own. A platform administrator invites people from the Supabase dashboard
--    (Authentication → Users → Invite user) with their name and role in the user metadata, for example
--    { "full_name": "Luiza Andrade", "role": "staff_admin" }. The trigger below creates their profile from it.
--    An invited user with no valid role gets no profile, and so no access, until an administrator sets one.
-- 2. platform_status() lets the app's Database page confirm the setup ran, without exposing any data.

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r text := new.raw_user_meta_data ->> 'role';
begin
  if r is not null and r in (select unnest(enum_range(null::app_role))::text) then
    insert into profiles (user_id, full_name, role)
    values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.email), r::app_role)
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- A signed-in person may read their own profile (name and role), nothing else.
drop policy if exists profiles_self_read on profiles;
create policy profiles_self_read on profiles for select using (user_id = auth.uid());

create or replace function platform_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tables', (select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'),
    'policies', (select count(*) from pg_policies where schemaname = 'public'),
    'setup', '2026-11-30'
  );
$$;
grant execute on function platform_status() to anon, authenticated;
