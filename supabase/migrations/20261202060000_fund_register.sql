-- Fund register on the database (Stage 1 of the fund books, 2 Dec 2026)
--
-- The fund tables prepared in November are extended to hold what the app's screens use, and linked to the GP
-- organisations onboarded on the platform. Access:
--   · the firm's fund staff (administrator, accounting, operations) create and change funds, investors, closes and
--     commitments; other staff (compliance) read them;
--   · a GP's people read their own funds, and the investors and commitments in them, and change nothing;
--   · an investor's people read their own investor record, their commitments and the funds they are in.
-- Every change is written to the audit log by the database. Safe to run again.

-- 1. Funds: linked to the GP organisation, with the terms and details the screens show.
alter table funds add column if not exists gp_org text references organizations (id);
alter table funds add column if not exists short_name text;
alter table funds add column if not exists lei text;
alter table funds add column if not exists management_fee text;   -- as the LPA states it, e.g. "2.0% on commitments"
alter table funds add column if not exists term text;
alter table funds add column if not exists auditor text;
alter table funds add column if not exists bank text;
alter table funds add column if not exists first_close date;
alter table funds add column if not exists final_close date;
alter table funds add column if not exists lpa jsonb;              -- the sections notices cite (calls, defaults, cure)
alter table funds add column if not exists card jsonb;             -- how the fund is presented in the offering
alter table funds add column if not exists created_by uuid references auth.users;
alter table funds alter column gp_name drop not null;
alter table funds drop constraint if exists funds_status_check;
alter table funds add constraint funds_status_check check (status in ('Fundraising', 'Investing', 'Harvesting', 'Fully called', 'Liquidated'));
create index if not exists funds_by_gp on funds (gp_org);

-- 2. Investors: contact details for notices.
alter table investors add column if not exists contact text;
alter table investors add column if not exists email text;
alter table investors add column if not exists address text[];      -- notices are held until a mailing address is on file
alter table investors add column if not exists created_by uuid references auth.users;
alter table investors drop constraint if exists investors_kyc_check;
alter table investors add constraint investors_kyc_check check (kyc_status in ('Pending', 'Under review', 'Clear', 'Expiring'));

-- 3. Commitments: who recorded them and when.
alter table commitments add column if not exists created_at timestamptz not null default now();
alter table commitments add column if not exists created_by uuid references auth.users;

-- 4. Who is who.
create or replace function is_fund_staff() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where user_id = auth.uid() and role::text in ('staff_admin', 'staff_accounting', 'staff_operations'));
$$;

-- An investor's people: linked on their profile, or through investor_users.
create or replace function my_investor_ids() returns setof text language sql stable security definer set search_path = public as $$
  select investor_id from investor_users where user_id = auth.uid()
  union
  select investor_id from profiles where user_id = auth.uid() and investor_id is not null;
$$;

-- A GP's people: the funds of the GP organisation on their profile.
create or replace function my_gp_fund_ids() returns setof text language sql stable security definer set search_path = public as $$
  select f.id from funds f join profiles p on p.org = f.gp_org
  where p.user_id = auth.uid() and p.party = 'gp' and f.gp_org is not null;
$$;

-- 5. Access rules. The November "staff do everything" rules are replaced.
drop policy if exists staff_all_funds on funds;
drop policy if exists staff_all_investors on investors;
drop policy if exists staff_all_commitments on commitments;
drop policy if exists lp_read_funds on funds;

drop policy if exists funds_read on funds;
create policy funds_read on funds for select using (
  is_staff() or id in (select my_gp_fund_ids()) or id in (select fund_id from commitments where investor_id in (select my_investor_ids()))
);
drop policy if exists funds_write on funds;
create policy funds_write on funds for insert with check (is_fund_staff());
drop policy if exists funds_update on funds;
create policy funds_update on funds for update using (is_fund_staff()) with check (is_fund_staff());

drop policy if exists investors_read on investors;
create policy investors_read on investors for select using (
  is_staff() or id in (select investor_id from commitments where fund_id in (select my_gp_fund_ids()))
);
drop policy if exists investors_write on investors;
create policy investors_write on investors for insert with check (is_fund_staff());
drop policy if exists investors_update on investors;
create policy investors_update on investors for update using (is_fund_staff()) with check (is_fund_staff());
-- (investors still read their own record through lp_read_investor)

drop policy if exists commitments_read on commitments;
create policy commitments_read on commitments for select using (is_staff() or fund_id in (select my_gp_fund_ids()));
drop policy if exists commitments_write on commitments;
create policy commitments_write on commitments for insert with check (is_fund_staff());
drop policy if exists commitments_update on commitments;
create policy commitments_update on commitments for update using (is_fund_staff()) with check (is_fund_staff());
-- (investors still read their own commitments through lp_read_commitments)

drop policy if exists closes_read on fund_closes;
create policy closes_read on fund_closes for select using (
  is_staff() or fund_id in (select my_gp_fund_ids()) or fund_id in (select fund_id from commitments where investor_id in (select my_investor_ids()))
);
drop policy if exists closes_write on fund_closes;
create policy closes_write on fund_closes for insert with check (is_fund_staff());
drop policy if exists closes_update on fund_closes;
create policy closes_update on fund_closes for update using (is_fund_staff()) with check (is_fund_staff());

-- Nothing in the register is deleted from the app: a fund is liquidated, a commitment set to a new amount.
grant select, insert, update on funds, investors, fund_closes, commitments to authenticated;
grant execute on function is_fund_staff(), my_investor_ids(), my_gp_fund_ids() to authenticated;

-- 6. Audit: every change to the register is recorded by the database itself, with who made it.
create or replace function audit_register() returns trigger language plpgsql security definer set search_path = public as $$
declare
  label text := case tg_table_name when 'funds' then 'fund' when 'investors' then 'investor' when 'fund_closes' then 'close' else 'commitment' end;
  rid text := new.id::text;
begin
  insert into audit_log (user_id, action, object_type, object_id, detail)
  values (auth.uid(), initcap(case tg_op when 'INSERT' then 'added' else 'changed' end) || ' ' || label, label, rid,
          case when tg_op = 'UPDATE' then jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new)) else to_jsonb(new) end);
  return new;
end $$;
drop trigger if exists audit_funds on funds;
create trigger audit_funds after insert or update on funds for each row execute function audit_register();
drop trigger if exists audit_investors on investors;
create trigger audit_investors after insert or update on investors for each row execute function audit_register();
drop trigger if exists audit_closes on fund_closes;
create trigger audit_closes after insert or update on fund_closes for each row execute function audit_register();
drop trigger if exists audit_commitments on commitments;
create trigger audit_commitments after insert or update on commitments for each row execute function audit_register();
