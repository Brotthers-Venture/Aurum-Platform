-- Organisations and people, managed from the platform (1 Dec 2026)
--
--   organizations   GPs (fund managers), tenants (multi-family offices running the platform under their brand) and
--                   clients (families and companies; a tenant's own clients carry its tenant_id).
--   people          the platform administrator lists everyone who has an account and sets who they are (role, party,
--                   organisation, access) from Access in the console, without SQL. Accounts themselves are still created in
--                   Supabase → Authentication → Users.
--
-- It also removes the sample rows loaded into the shared database (queue, records, dates, plans), so testing starts clean.
-- Safe to run again.

create table if not exists organizations (
  id           text primary key,                         -- short address name, e.g. 'strlex'
  kind         text not null check (kind in ('gp', 'tenant', 'client')),
  name         text not null,                            -- display name
  legal_name   text not null default '',
  entity_type  text not null default '',
  jurisdiction text not null default '',
  tenant_id    text references organizations on delete set null,   -- clients of a tenant
  brand        jsonb not null default '{}',              -- colours, logo, words for its portals
  details      jsonb not null default '{}',              -- contacts, domains, registration details
  status       text not null default 'Onboarding' check (status in ('Onboarding', 'Live', 'Paused')),
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid()
);
alter table organizations enable row level security;

drop policy if exists orgs_read on organizations;
create policy orgs_read on organizations for select using (is_staff() or id = my_org() or tenant_id = my_org());
drop policy if exists orgs_admin on organizations;
create policy orgs_admin on organizations for all using (my_role() = 'staff_admin') with check (my_role() = 'staff_admin');
-- A tenant's administrator adds and edits its own clients.
drop policy if exists orgs_tenant_clients on organizations;
create policy orgs_tenant_clients on organizations for insert with check (my_role() = 'tenant_member' and kind = 'client' and tenant_id = my_org());
drop policy if exists orgs_tenant_clients_edit on organizations;
create policy orgs_tenant_clients_edit on organizations for update using (my_role() = 'tenant_member' and tenant_id = my_org()) with check (tenant_id = my_org());
grant select, insert, update on organizations to authenticated;

-- ───────────── People: the administrator sees every account and sets who each person is ─────────────
create or replace function admin_people() returns table (user_id uuid, email text, created_at timestamptz, full_name text, role text, party text, org text, tenant_id text, investor_id text, hexas text[], title text)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(my_role(), '') <> 'staff_admin' then raise exception 'Only the platform administrator can see everyone'; end if;
  return query
    select u.id, u.email::text, u.created_at, p.full_name, p.role::text, p.party, p.org, p.tenant_id, p.investor_id, p.hexas, p.title
    from auth.users u left join profiles p on p.user_id = u.id
    order by u.created_at;
end $$;

create or replace function admin_set_person(p_user uuid, p_name text, p_role text, p_party text, p_org text, p_tenant text default null, p_investor text default null, p_hexas text[] default null, p_title text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(my_role(), '') <> 'staff_admin' then raise exception 'Only the platform administrator can set people'; end if;
  if p_user = auth.uid() and p_role <> 'staff_admin' then raise exception 'You cannot remove your own administrator role'; end if;
  if p_role not in (select unnest(enum_range(null::app_role))::text) then raise exception 'Unknown role'; end if;
  insert into profiles (user_id, full_name, role, party, org, tenant_id, investor_id, hexas, title)
  values (p_user, coalesce(nullif(trim(p_name), ''), 'Unnamed'), p_role::app_role, p_party, nullif(p_org, ''), nullif(p_tenant, ''), nullif(p_investor, ''), p_hexas, nullif(p_title, ''))
  on conflict (user_id) do update set
    full_name = excluded.full_name, role = excluded.role, party = excluded.party, org = excluded.org,
    tenant_id = excluded.tenant_id, investor_id = excluded.investor_id, hexas = excluded.hexas, title = excluded.title;
  insert into audit_log (user_id, action, object_type, object_id, detail)
  values (auth.uid(), 'Set access', 'person', p_user::text, jsonb_build_object('role', p_role, 'party', p_party, 'org', p_org, 'hexas', p_hexas));
end $$;
grant execute on function admin_people(), admin_set_person(uuid, text, text, text, text, text, text, text[], text) to authenticated;

-- ───────────── A clean start: remove the sample rows loaded into the shared database ─────────────
-- Records are append-only; sample records (marked sample) are the one exception, so they can be cleared.
create or replace function forbid_record_change() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.sample then return old; end if;
  raise exception 'Compliance records cannot be changed or deleted';
end $$;

delete from desk_items where id like 'd-%';            -- the sample queue (its steps go with it)
delete from compliance_records where sample;           -- sample history
delete from compliance_dates where sample;             -- sample calendar dates
delete from plans where id in ('stx-bahf-pp', 'cascade-gp-onboarding');
delete from plan_folders where id in ('f-strlex', 'f-stx-bahf', 'f-cascade', 'f-onboarding', 'f-form-2026', 'f-offer-castle');
