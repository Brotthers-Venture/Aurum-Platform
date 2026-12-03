-- Aurum Platform — database setup. Paste the whole file into Supabase → SQL Editor → New query → Run.
-- Built 2026-12-01 from supabase/migrations, in order. Run it once, on an empty project.

-- ════════ 20261124000000_fund_accounting_core.sql ════════
-- Aurum Platform — fund administration core schema (Supabase / Postgres)
-- Mirrors src/lib/accounting/* so the UI can switch from sample data to live tables.
-- Money is stored as bigint cents; every journal entry must balance.

create extension if not exists "pgcrypto";

-- ───────────────────────── Identity & access ─────────────────────────
create type app_role as enum ('staff_admin', 'staff_accounting', 'staff_operations', 'investor_signatory', 'investor_viewer');

create table profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  full_name    text not null,
  role         app_role not null,
  created_at   timestamptz not null default now()
);

create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where user_id = auth.uid() and role::text like 'staff_%');
$$;

-- ───────────────────────── Master data ─────────────────────────
create table funds (
  id              text primary key,
  name            text not null,
  legal_form      text not null,
  domicile        text not null,
  base_currency   char(3) not null check (base_currency in ('USD','BRL','EUR')),
  vintage         int,
  strategy        text,
  status          text not null default 'Fundraising',
  target_size     bigint,
  gp_name         text not null,
  manager_name    text,
  hurdle_rate     numeric(6,4) not null default 0.08,
  carry_rate      numeric(6,4) not null default 0.20,
  catch_up        numeric(6,4) not null default 1.00,
  equalization_rate numeric(6,4) not null default 0.08,
  co_administrator text,
  created_at      timestamptz not null default now()
);

create table investors (
  id              text primary key,
  legal_name      text not null,
  investor_type   text not null,
  jurisdiction    text not null,
  tax_form        text not null check (tax_form in ('W-9','W-8BEN','W-8BEN-E','W-8IMY')),
  kyc_status      text not null default 'Pending',
  relationship_manager text,
  created_at      timestamptz not null default now()
);

-- Which portal users may see which investing entities.
create table investor_users (
  investor_id text references investors on delete cascade,
  user_id     uuid references auth.users on delete cascade,
  can_sign    boolean not null default false,
  notices     text[] not null default '{calls,distributions,reports,tax}',
  primary key (investor_id, user_id)
);

create or replace function my_investor_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select investor_id from investor_users where user_id = auth.uid();
$$;

create table fund_closes (
  id          uuid primary key default gen_random_uuid(),
  fund_id     text not null references funds,
  close_date  date not null,
  sequence    int not null,
  status      text not null default 'Scheduled' check (status in ('Scheduled','Posted')),
  unique (fund_id, sequence)
);

create table commitments (
  id            uuid primary key default gen_random_uuid(),
  fund_id       text not null references funds,
  investor_id   text not null references investors,
  close_id      uuid not null references fund_closes,
  amount_cents  bigint not null check (amount_cents > 0),
  unique (fund_id, investor_id)
);

-- ───────────────────────── General ledger ─────────────────────────
create table accounts (
  code        text primary key,
  name        text not null,
  type        text not null check (type in ('asset','liability','equity','income','expense')),
  partner_level boolean not null default false
);

insert into accounts (code, name, type, partner_level) values
  ('1000','Cash and cash equivalents','asset',false),
  ('1100','Investments, at cost','asset',false),
  ('1150','Unrealized appreciation on investments','asset',false),
  ('1200','Capital contributions receivable','asset',true),
  ('2300','Equalization interest payable','liability',false),
  ('3000','Partners'' capital — contributions','equity',true),
  ('3100','Partners'' capital — distributions','equity',true),
  ('4000','Investment income','income',false),
  ('4100','Net realized gain on investments','income',false),
  ('4200','Net change in unrealized appreciation','income',false),
  ('5000','Management fees','expense',false),
  ('5100','Fund expenses','expense',false),
  ('5200','Organizational costs','expense',false);

create table journal_entries (
  id          uuid primary key default gen_random_uuid(),
  fund_id     text not null references funds,
  entry_no    text not null,
  entry_date  date not null,
  memo        text not null,
  source      text not null,
  source_ref  text,
  posted_by   uuid references auth.users,
  posted_at   timestamptz not null default now(),
  reverses    uuid references journal_entries,
  unique (fund_id, entry_no)
);

create table journal_lines (
  id            bigint generated always as identity primary key,
  entry_id      uuid not null references journal_entries on delete restrict,
  account_code  text not null references accounts,
  investor_id   text references investors,
  debit_cents   bigint not null default 0 check (debit_cents >= 0),
  credit_cents  bigint not null default 0 check (credit_cents >= 0),
  check ((debit_cents = 0) <> (credit_cents = 0))
);

create index on journal_lines (entry_id);
create index on journal_lines (account_code, investor_id);

-- Partner-level accounts must carry an investor; others must not.
create or replace function check_partner_tag() returns trigger language plpgsql as $$
declare is_partner boolean;
begin
  select partner_level into is_partner from accounts where code = new.account_code;
  if is_partner and new.investor_id is null then
    raise exception 'Account % requires an investor tag', new.account_code;
  end if;
  if not is_partner and new.investor_id is not null then
    raise exception 'Account % must not carry an investor tag', new.account_code;
  end if;
  return new;
end $$;
create trigger journal_lines_partner_tag before insert on journal_lines for each row execute function check_partner_tag();

-- Every entry must balance; checked at commit so lines can be inserted one by one.
create or replace function check_entry_balanced() returns trigger language plpgsql as $$
declare dr bigint; cr bigint;
begin
  select coalesce(sum(debit_cents),0), coalesce(sum(credit_cents),0) into dr, cr
  from journal_lines where entry_id = new.entry_id;
  if dr <> cr then
    raise exception 'Journal entry % is unbalanced: debits % vs credits %', new.entry_id, dr, cr;
  end if;
  return null;
end $$;
create constraint trigger journal_lines_balanced after insert on journal_lines
  deferrable initially deferred for each row execute function check_entry_balanced();

-- Posted books are immutable: corrections are made with reversing entries.
create or replace function forbid_change() returns trigger language plpgsql as $$
begin raise exception 'Posted journal data cannot be modified; post a reversing entry instead'; end $$;
create trigger journal_lines_immutable before update or delete on journal_lines for each row execute function forbid_change();
create trigger journal_entries_immutable before update or delete on journal_entries for each row execute function forbid_change();

-- ───────────────────────── Capital activity ─────────────────────────
create table capital_calls (
  id            uuid primary key default gen_random_uuid(),
  fund_id       text not null references funds,
  call_number   int not null,
  notice_date   date not null,
  due_date      date not null check (due_date > notice_date),
  basis         text not null default 'commitment' check (basis in ('commitment','unfunded')),
  status        text not null default 'Draft' check (status in ('Draft','In review','Approved','Issued','Partially funded','Funded','Cancelled')),
  prepared_by   uuid references auth.users,
  reviewed_by   uuid references auth.users,
  approved_by   uuid references auth.users,
  check (reviewed_by is null or reviewed_by <> prepared_by), -- four-eyes
  unique (fund_id, call_number)
);

create table capital_call_items (
  id            bigint generated always as identity primary key,
  call_id       uuid not null references capital_calls on delete cascade,
  kind          text not null check (kind in ('investment','management_fee','fund_expense','organizational')),
  description   text not null,
  amount_cents  bigint not null check (amount_cents > 0)
);

create table capital_call_allocations (
  call_id       uuid not null references capital_calls on delete cascade,
  investor_id   text not null references investors,
  amount_cents  bigint not null,
  paid_cents    bigint not null default 0,
  paid_date     date,
  bank_txn_id   uuid,
  primary key (call_id, investor_id)
);

create table distributions (
  id                uuid primary key default gen_random_uuid(),
  fund_id           text not null references funds,
  payment_date      date not null,
  source            text not null,
  return_of_capital_cents bigint not null default 0,
  realized_gain_cents     bigint not null default 0,
  income_cents            bigint not null default 0,
  status            text not null default 'Draft' check (status in ('Draft','In review','Approved','Scheduled','Paid')),
  waterfall         jsonb,            -- tier-by-tier result at approval
  prepared_by       uuid references auth.users,
  approved_by       uuid references auth.users
);

create table distribution_allocations (
  distribution_id uuid not null references distributions on delete cascade,
  investor_id     text not null references investors,
  gross_cents     bigint not null,
  withholding_cents bigint not null default 0,
  primary key (distribution_id, investor_id)
);

create table valuations (
  id          uuid primary key default gen_random_uuid(),
  fund_id     text not null references funds,
  as_of       date not null,
  change_cents bigint not null,
  memo        text not null
);

create table transfers (
  id            uuid primary key default gen_random_uuid(),
  fund_id       text not null references funds,
  from_investor text not null references investors,
  to_investor   text not null references investors,
  fraction      numeric(9,8) not null check (fraction > 0 and fraction <= 1),
  requested_on  date not null,
  effective_on  date not null,
  status        text not null default 'Requested' check (status in ('Requested','GP consent','Documentation','Completed','Withdrawn')),
  consideration text
);

create table equalizations (
  id            uuid primary key default gen_random_uuid(),
  close_id      uuid not null references fund_closes,
  investor_id   text not null references investors,
  principal_cents bigint not null,  -- positive = paid in by incoming partner; negative = refunded to existing partner
  interest_cents  bigint not null default 0
);

-- ───────────────────────── Banking (Plaid / statements) ─────────────────────────
create table bank_accounts (
  id              uuid primary key default gen_random_uuid(),
  fund_id         text references funds,
  investor_id     text references investors,
  institution     text not null,
  account_name    text not null,
  mask            text not null,
  currency        char(3) not null,
  purpose         text not null,
  connection      text not null default 'Manual statements' check (connection in ('Plaid','Bank API','Statement import','Manual statements')),
  plaid_item_id   text,           -- access token lives in Vault, never in this table
  verified_at     timestamptz,
  check ((fund_id is null) <> (investor_id is null))
);

create table bank_transactions (
  id              uuid primary key default gen_random_uuid(),
  bank_account_id uuid not null references bank_accounts,
  external_id     text not null,            -- Plaid transaction_id or statement line ref
  posted_date     date not null,
  amount_cents    bigint not null,          -- positive = inflow
  description     text,
  counterparty    text,
  matched_entry   uuid references journal_entries,
  unique (bank_account_id, external_id)
);

-- ───────────────────────── Investor self-service ─────────────────────────
create table profile_change_requests (
  id            uuid primary key default gen_random_uuid(),
  investor_id   text not null references investors,
  field         text not null,
  old_value     jsonb,
  new_value     jsonb not null,
  control       text not null,           -- e.g. 'callback + 5-day hold' for bank changes
  submitted_by  uuid not null references auth.users,
  submitted_at  timestamptz not null default now(),
  status        text not null default 'Pending review' check (status in ('Pending review','Approved','Rejected')),
  reviewed_by   uuid references auth.users,
  check (reviewed_by is null or reviewed_by <> submitted_by)
);

-- ───────────────────────── Row-level security ─────────────────────────
alter table funds enable row level security;
alter table investors enable row level security;
alter table commitments enable row level security;
alter table journal_entries enable row level security;
alter table journal_lines enable row level security;
alter table capital_calls enable row level security;
alter table capital_call_allocations enable row level security;
alter table distributions enable row level security;
alter table distribution_allocations enable row level security;
alter table bank_accounts enable row level security;
alter table bank_transactions enable row level security;
alter table profile_change_requests enable row level security;

-- Staff: full access to everything.
create policy staff_all_funds on funds for all using (is_staff()) with check (is_staff());
create policy staff_all_investors on investors for all using (is_staff()) with check (is_staff());
create policy staff_all_commitments on commitments for all using (is_staff()) with check (is_staff());
create policy staff_all_je on journal_entries for all using (is_staff()) with check (is_staff());
create policy staff_all_jl on journal_lines for all using (is_staff()) with check (is_staff());
create policy staff_all_calls on capital_calls for all using (is_staff()) with check (is_staff());
create policy staff_all_call_alloc on capital_call_allocations for all using (is_staff()) with check (is_staff());
create policy staff_all_dist on distributions for all using (is_staff()) with check (is_staff());
create policy staff_all_dist_alloc on distribution_allocations for all using (is_staff()) with check (is_staff());
create policy staff_all_bank on bank_accounts for all using (is_staff()) with check (is_staff());
create policy staff_all_bank_txn on bank_transactions for all using (is_staff()) with check (is_staff());
create policy staff_all_pcr on profile_change_requests for all using (is_staff()) with check (is_staff());

-- Investors: read only their own records; funds they are invested in.
create policy lp_read_investor on investors for select using (id in (select my_investor_ids()));
create policy lp_read_commitments on commitments for select using (investor_id in (select my_investor_ids()));
create policy lp_read_funds on funds for select using (id in (select fund_id from commitments where investor_id in (select my_investor_ids())));
create policy lp_read_call_alloc on capital_call_allocations for select using (investor_id in (select my_investor_ids()));
create policy lp_read_calls on capital_calls for select using (
  status not in ('Draft','In review') and id in (select call_id from capital_call_allocations where investor_id in (select my_investor_ids()))
);
create policy lp_read_dist_alloc on distribution_allocations for select using (investor_id in (select my_investor_ids()));
create policy lp_read_bank on bank_accounts for select using (investor_id in (select my_investor_ids()));
create policy lp_read_own_pcr on profile_change_requests for select using (investor_id in (select my_investor_ids()));
create policy lp_create_pcr on profile_change_requests for insert with check (
  investor_id in (select my_investor_ids()) and submitted_by = auth.uid() and status = 'Pending review'
);

-- Partner capital balances from the ledger (allocated income is computed by the accounting engine).
-- security_invoker keeps RLS in force for portal users.
create view partner_capital with (security_invoker = true) as
select je.fund_id,
       jl.investor_id,
       sum(case when jl.account_code = '3000' then jl.credit_cents - jl.debit_cents else 0 end) as called_cents,
       sum(case when jl.account_code = '1200' then jl.debit_cents - jl.credit_cents else 0 end) as receivable_cents,
       sum(case when jl.account_code = '3100' then jl.debit_cents - jl.credit_cents else 0 end) as distributed_cents
from journal_lines jl
join journal_entries je on je.id = jl.entry_id
where jl.investor_id is not null
group by je.fund_id, jl.investor_id;

-- ════════ 20261124010000_access_audit_lpa.sql ════════
-- Aurum Platform — access control, audit log and LPA review with human approval.
-- Role/permission seeds are generated from src/lib/access.ts.

-- ───────────────────────── Roles, permissions, scopes ─────────────────────────
create table permissions (
  key    text primary key,
  area   text not null,
  label  text not null
);

create table roles (
  id          text primary key,
  name        text not null,
  audience    text not null check (audience in ('Aurum staff','Client (GP)','Investor','External')),
  description text not null
);

create table role_permissions (
  role_id        text references roles on delete cascade,
  permission_key text references permissions on delete cascade,
  primary key (role_id, permission_key)
);

-- A user can hold several role grants, each limited to a scope and optionally expiring.
create table user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  role_id     text not null references roles,
  scope_type  text not null check (scope_type in ('platform','fund','investor')),
  scope_id    text,                      -- fund id or investor id; null for platform scope
  granted_by  uuid references auth.users,
  granted_at  timestamptz not null default now(),
  expires_at  timestamptz,
  check ((scope_type = 'platform') = (scope_id is null)),
  check (granted_by is null or granted_by <> user_id)   -- nobody grants their own access
);

create or replace function has_permission(p_key text, p_fund text default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from user_roles ur
    join role_permissions rp on rp.role_id = ur.role_id and rp.permission_key = p_key
    where ur.user_id = auth.uid()
      and (ur.expires_at is null or ur.expires_at > now())
      and (ur.scope_type = 'platform' or (ur.scope_type = 'fund' and ur.scope_id = p_fund))
  );
$$;

-- ───────────────────────── Audit log (append-only) ─────────────────────────
create table audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid references auth.users,
  action      text not null,
  object_type text not null,
  object_id   text,
  detail      jsonb,
  ip          inet
);

create or replace function forbid_audit_change() returns trigger language plpgsql as $$
begin raise exception 'The audit log is append-only'; end $$;
create trigger audit_log_immutable before update or delete on audit_log
  for each row execute function forbid_audit_change();

-- ───────────────────────── LPA review ─────────────────────────
create table lpa_documents (
  id          uuid primary key default gen_random_uuid(),
  fund_id     text not null references funds,
  kind        text not null check (kind in ('LPA','Amendment','Side letter')),
  name        text not null,
  document_date date not null,
  investor_id text references investors,            -- side letters only
  storage_path text not null,                        -- Supabase Storage object
  sha256      text not null,                         -- proves which file was reviewed
  uploaded_by uuid not null references auth.users,
  uploaded_at timestamptz not null default now(),
  check ((kind = 'Side letter') = (investor_id is not null))
);

create table lpa_reviews (
  id                 uuid primary key default gen_random_uuid(),
  fund_id            text not null references funds,
  version            int not null,
  effective_date     date not null,
  model              text not null,
  status             text not null default 'Aurum review' check (status in ('Aurum review','GP confirmation','Applied','Returned','Superseded')),
  prepared_by        uuid not null references auth.users,
  prepared_at        timestamptz not null default now(),
  aurum_approved_by  uuid references auth.users,
  aurum_approved_at  timestamptz,
  gp_approved_by     uuid references auth.users,
  gp_approved_at     timestamptz,
  unique (fund_id, version),
  -- four-eyes: three different people prepare, approve for Aurum and confirm for the GP
  check (aurum_approved_by is null or aurum_approved_by <> prepared_by),
  check (gp_approved_by is null or (gp_approved_by <> prepared_by and gp_approved_by <> aurum_approved_by)),
  check (status <> 'Applied' or (aurum_approved_by is not null and gp_approved_by is not null))
);

create table lpa_review_documents (
  review_id   uuid references lpa_reviews on delete cascade,
  document_id uuid references lpa_documents,
  primary key (review_id, document_id)
);

create table lpa_terms (
  id            uuid primary key default gen_random_uuid(),
  review_id     uuid not null references lpa_reviews on delete cascade,
  term_key      text not null,
  status        text not null check (status in ('extracted','not_found','ambiguous')),
  value         text,
  document_id   uuid references lpa_documents,
  clause        text,
  page          int,
  quote         text,
  readings      jsonb,
  verification  text not null check (verification in ('verified','needs_decision','not_applicable')),
  decision      text check (decision in ('approved','corrected','rejected','reading_selected','confirmed_absent')),
  decided_value text,
  decision_source text,                -- required when an approver corrects or enters a value
  decision_note text,                  -- required when choosing between readings
  decided_by    uuid references auth.users,
  decided_at    timestamptz,
  unique (review_id, term_key),
  -- nothing implied: an extracted value must carry its quote and location
  check (status <> 'extracted' or (value is not null and quote is not null and clause is not null and page is not null)),
  check (status <> 'not_found' or value is null),
  check (status <> 'ambiguous' or jsonb_array_length(readings) >= 2),
  check (decision is distinct from 'corrected' or (decided_value is not null and decision_source is not null)),
  check (decision is distinct from 'reading_selected' or decision_note is not null)
);

-- The preparer cannot decide terms on their own review.
create or replace function check_term_decider() returns trigger language plpgsql as $$
declare preparer uuid;
begin
  if new.decided_by is null then return new; end if;
  select prepared_by into preparer from lpa_reviews where id = new.review_id;
  if new.decided_by = preparer then
    raise exception 'Four-eyes: the preparer of review % cannot decide its terms', new.review_id;
  end if;
  return new;
end $$;
create trigger lpa_terms_decider before insert or update on lpa_terms for each row execute function check_term_decider();

-- A review can only move to GP confirmation once every term is decided and none rejected.
create or replace function check_review_complete() returns trigger language plpgsql as $$
begin
  if new.status in ('GP confirmation','Applied') and exists (
    select 1 from lpa_terms where review_id = new.id and (decision is null or decision = 'rejected')
  ) then
    raise exception 'Review % has undecided or rejected terms', new.id;
  end if;
  return new;
end $$;
create trigger lpa_reviews_complete before update on lpa_reviews for each row execute function check_review_complete();

-- Applied economics, versioned by effective date; earlier periods keep earlier versions.
create table fund_economics_versions (
  id             uuid primary key default gen_random_uuid(),
  fund_id        text not null references funds,
  review_id      uuid not null references lpa_reviews,
  effective_date date not null,
  terms          jsonb not null,
  applied_at     timestamptz not null default now(),
  unique (fund_id, effective_date)
);
create or replace function forbid_economics_change() returns trigger language plpgsql as $$
begin raise exception 'Applied economics are immutable; approve a new version instead'; end $$;
create trigger fund_economics_immutable before update or delete on fund_economics_versions
  for each row execute function forbid_economics_change();

-- ───────────────────────── RLS ─────────────────────────
alter table user_roles enable row level security;
alter table audit_log enable row level security;
alter table lpa_documents enable row level security;
alter table lpa_reviews enable row level security;
alter table lpa_terms enable row level security;
alter table fund_economics_versions enable row level security;

create policy manage_user_roles on user_roles for all using (has_permission('platform.users.manage')) with check (has_permission('platform.users.manage'));
create policy own_user_roles on user_roles for select using (user_id = auth.uid());
create policy read_audit on audit_log for select using (has_permission('platform.audit.view'));
create policy insert_audit on audit_log for insert with check (user_id = auth.uid());

create policy lpa_docs_read on lpa_documents for select using (has_permission('fund.view', fund_id));
create policy lpa_docs_write on lpa_documents for insert with check (has_permission('economics.prepare', fund_id) and uploaded_by = auth.uid());
create policy lpa_reviews_read on lpa_reviews for select using (has_permission('fund.view', fund_id));
create policy lpa_reviews_prepare on lpa_reviews for insert with check (has_permission('economics.prepare', fund_id) and prepared_by = auth.uid());
create policy lpa_reviews_approve on lpa_reviews for update using (has_permission('economics.approve', fund_id));
create policy lpa_terms_read on lpa_terms for select using (exists (select 1 from lpa_reviews r where r.id = review_id and has_permission('fund.view', r.fund_id)));
create policy lpa_terms_decide on lpa_terms for update using (exists (select 1 from lpa_reviews r where r.id = review_id and has_permission('economics.approve', r.fund_id)));
create policy economics_read on fund_economics_versions for select using (has_permission('fund.view', fund_id));

-- ───────────────────────── Seeds (generated) ─────────────────────────
insert into permissions (key, area, label) values
  ('platform.users.manage', 'Platform', 'Manage users and roles'),
  ('platform.audit.view', 'Platform', 'View audit log'),
  ('fund.view', 'Fund setup & economics', 'View funds'),
  ('fund.setup.edit', 'Fund setup & economics', 'Edit fund setup'),
  ('economics.prepare', 'Fund setup & economics', 'Run LPA review, prepare economics'),
  ('economics.approve', 'Fund setup & economics', 'Approve fund economics'),
  ('ledger.view', 'Accounting', 'View general ledger'),
  ('ledger.post', 'Accounting', 'Post journal entries'),
  ('ledger.close_period', 'Accounting', 'Close accounting periods'),
  ('calls.prepare', 'Capital activity', 'Prepare capital calls'),
  ('calls.review', 'Capital activity', 'Review capital calls'),
  ('calls.approve_gp', 'Capital activity', 'Approve calls as GP'),
  ('distributions.prepare', 'Capital activity', 'Prepare distributions'),
  ('distributions.approve_gp', 'Capital activity', 'Approve distributions as GP'),
  ('onboarding.manage', 'Investors & compliance', 'Manage onboarding'),
  ('kyc.decide', 'Investors & compliance', 'Decide KYC / AML matches'),
  ('investors.view_all', 'Investors & compliance', 'View all investor records'),
  ('investors.change_review', 'Investors & compliance', 'Approve investor profile changes'),
  ('banking.view', 'Banking', 'View bank accounts and transactions'),
  ('banking.connect', 'Banking', 'Connect bank accounts (Plaid)'),
  ('portal.view_own', 'Investor portal', 'View own investments and documents'),
  ('portal.sign', 'Investor portal', 'Sign subscription documents'),
  ('portal.change_bank', 'Investor portal', 'Request bank account changes');

insert into roles (id, name, audience, description) values
  ('platform_admin', 'Platform administrator', 'Aurum staff', 'Manages users, roles and settings. Cannot approve money movement or economics — administration is kept separate from operations.'),
  ('fund_services_head', 'Head of Fund Services', 'Aurum staff', 'Senior approver. Reviews capital activity and approves fund economics prepared by others.'),
  ('fund_accountant', 'Fund accountant', 'Aurum staff', 'Runs the books: prepares calls, distributions and entries, runs LPA reviews. Cannot approve own work.'),
  ('compliance_officer', 'Compliance officer', 'Aurum staff', 'Owns KYC/AML decisions, onboarding approval and investor profile changes, including bank account changes.'),
  ('relationship_manager', 'Relationship manager', 'Aurum staff', 'Client-facing. Invites investors and follows onboarding; no access to post or approve accounting.'),
  ('auditor', 'External auditor', 'External', 'Read-only access to the ledger, documents and audit log for the audit period. Expires automatically.'),
  ('gp_principal', 'GP principal', 'Client (GP)', 'Fund manager signatory. Final approval of capital calls, distributions and the fund economics Aurum prepares.'),
  ('gp_staff', 'GP team member', 'Client (GP)', 'Fund manager''s team (CFO, IR). Views funds, investors and reports; no approvals.'),
  ('investor_signatory', 'Investor — authorized signatory', 'Investor', 'Signs subscriptions and requests changes to banking and contacts.'),
  ('investor_viewer', 'Investor — viewer', 'Investor', 'Accountants, advisors and family members with read-only access to statements and documents.');

insert into role_permissions (role_id, permission_key) values
  ('platform_admin', 'platform.users.manage'),
  ('platform_admin', 'platform.audit.view'),
  ('platform_admin', 'fund.view'),
  ('platform_admin', 'ledger.view'),
  ('platform_admin', 'investors.view_all'),
  ('platform_admin', 'banking.view'),
  ('fund_services_head', 'platform.audit.view'),
  ('fund_services_head', 'fund.view'),
  ('fund_services_head', 'fund.setup.edit'),
  ('fund_services_head', 'economics.prepare'),
  ('fund_services_head', 'economics.approve'),
  ('fund_services_head', 'ledger.view'),
  ('fund_services_head', 'ledger.post'),
  ('fund_services_head', 'ledger.close_period'),
  ('fund_services_head', 'calls.prepare'),
  ('fund_services_head', 'calls.review'),
  ('fund_services_head', 'distributions.prepare'),
  ('fund_services_head', 'onboarding.manage'),
  ('fund_services_head', 'kyc.decide'),
  ('fund_services_head', 'investors.view_all'),
  ('fund_services_head', 'investors.change_review'),
  ('fund_services_head', 'banking.view'),
  ('fund_services_head', 'banking.connect'),
  ('fund_accountant', 'fund.view'),
  ('fund_accountant', 'economics.prepare'),
  ('fund_accountant', 'ledger.view'),
  ('fund_accountant', 'ledger.post'),
  ('fund_accountant', 'calls.prepare'),
  ('fund_accountant', 'calls.review'),
  ('fund_accountant', 'distributions.prepare'),
  ('fund_accountant', 'investors.view_all'),
  ('fund_accountant', 'banking.view'),
  ('compliance_officer', 'fund.view'),
  ('compliance_officer', 'onboarding.manage'),
  ('compliance_officer', 'kyc.decide'),
  ('compliance_officer', 'investors.view_all'),
  ('compliance_officer', 'investors.change_review'),
  ('compliance_officer', 'platform.audit.view'),
  ('relationship_manager', 'fund.view'),
  ('relationship_manager', 'onboarding.manage'),
  ('auditor', 'fund.view'),
  ('auditor', 'ledger.view'),
  ('auditor', 'platform.audit.view'),
  ('auditor', 'banking.view'),
  ('gp_principal', 'fund.view'),
  ('gp_principal', 'economics.approve'),
  ('gp_principal', 'ledger.view'),
  ('gp_principal', 'calls.approve_gp'),
  ('gp_principal', 'distributions.approve_gp'),
  ('gp_principal', 'investors.view_all'),
  ('gp_principal', 'banking.view'),
  ('gp_staff', 'fund.view'),
  ('gp_staff', 'ledger.view'),
  ('gp_staff', 'investors.view_all'),
  ('investor_signatory', 'portal.view_own'),
  ('investor_signatory', 'portal.sign'),
  ('investor_signatory', 'portal.change_bank'),
  ('investor_viewer', 'portal.view_own');

-- ════════ 20261124020000_corporate_documents.sql ════════
-- Corporate records for each vehicle: legal identity (LEI) and versioned formation documents.
-- Files live in the private Storage bucket "fund-documents" at {gp_id}/{fund_id}/{doc_type}/v{n}-{file};
-- this table is the register. Files are never overwritten: a new version supersedes; labels can be edited; removal archives.

-- ── Legal identity on the fund ─────────────────────────────────────────────
alter table funds
  add column gp_id            text,
  add column lei              text unique check (lei ~ '^[A-Z0-9]{18}[0-9]{2}$'),
  add column lei_verified_at  timestamptz,
  add column gleif_snapshot   jsonb,            -- the GLEIF record as captured (legal name, addresses, status…)
  add column registry_number  text,
  add column formation_date   date;

-- ── Document register ─────────────────────────────────────────────────────
create table fund_documents (
  id              uuid primary key default gen_random_uuid(),
  fund_id         text not null references funds(id),
  doc_type        text not null check (doc_type in (
                    'certificate_formation','lpa','ein_letter','good_standing','ppm','subscription_form',
                    'gp_agreement','ima','admin_agreement','side_letter','amendment','lei_record','other')),
  title           text not null,
  storage_path    text not null unique,
  sha256          char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes      bigint not null check (size_bytes > 0),
  mime_type       text not null,
  effective_date  date,
  version         int not null default 1 check (version >= 1),
  supersedes      uuid references fund_documents(id),
  visibility      text not null default 'internal' check (visibility in ('internal','gp','investors')),
  uploaded_by     uuid not null references auth.users(id),
  uploaded_at     timestamptz not null default now(),
  archived_at     timestamptz,                      -- "removed" from the data room; the file and row are kept
  unique (fund_id, storage_path)
);
create index fund_documents_fund on fund_documents (fund_id, doc_type);

-- A new version must point at the version it replaces, for the same fund and type.
create or replace function check_document_version() returns trigger language plpgsql as $$
declare prev fund_documents;
begin
  if new.supersedes is null then
    if new.version <> 1 then raise exception 'version % must supersede an earlier version', new.version; end if;
    return new;
  end if;
  select * into prev from fund_documents where id = new.supersedes;
  if prev.fund_id <> new.fund_id or prev.doc_type <> new.doc_type then
    raise exception 'a document can only supersede one of the same fund and type';
  end if;
  if new.version <> prev.version + 1 then raise exception 'version must be %', prev.version + 1; end if;
  if exists (select 1 from fund_documents where supersedes = new.supersedes) then
    raise exception 'that version has already been superseded';
  end if;
  return new;
end $$;
create trigger fund_documents_version before insert on fund_documents for each row execute function check_document_version();

-- The file is immutable; only its labels may change (name, type, access, effective date) or it may be archived.
create or replace function guard_document_change() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'fund documents cannot be deleted; archive them instead'; end if;
  if (new.id, new.fund_id, new.storage_path, new.sha256, new.size_bytes, new.mime_type, new.version, new.supersedes, new.uploaded_by, new.uploaded_at)
     is distinct from
     (old.id, old.fund_id, old.storage_path, old.sha256, old.size_bytes, old.mime_type, old.version, old.supersedes, old.uploaded_by, old.uploaded_at) then
    raise exception 'a stored file cannot be changed; upload a new version instead';
  end if;
  if old.archived_at is not null and new.archived_at is null then raise exception 'archived documents stay archived'; end if;
  return new;
end $$;
create trigger fund_documents_guard before update or delete on fund_documents for each row execute function guard_document_change();

-- Current version of each document
create view fund_documents_current with (security_invoker = true) as
select d.* from fund_documents d
where d.archived_at is null and not exists (select 1 from fund_documents n where n.supersedes = d.id);

-- ── Row-level security ────────────────────────────────────────────────────
alter table fund_documents enable row level security;

-- Aurum staff and the fund's GP (fund.view is scoped per fund) see everything not marked internal-only;
-- internal documents need setup rights. Investors see only investor-visible files of funds they are in.
create policy fund_docs_read_admin on fund_documents for select
  using (has_permission('fund.view', fund_id) and (visibility <> 'internal' or has_permission('fund.setup.edit', fund_id)));
create policy fund_docs_read_investor on fund_documents for select
  using (visibility = 'investors'
         and exists (select 1 from commitments c where c.fund_id = fund_documents.fund_id and c.investor_id in (select my_investor_ids())));
create policy fund_docs_insert on fund_documents for insert
  with check (has_permission('fund.setup.edit', fund_id) and uploaded_by = auth.uid());
create policy fund_docs_relabel on fund_documents for update
  using (has_permission('fund.setup.edit', fund_id)) with check (has_permission('fund.setup.edit', fund_id));

-- ── Storage bucket + object policies (only where Supabase Storage exists) ──
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('fund-documents', 'fund-documents', false, 52428800,
            array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg','application/json'])
    on conflict (id) do nothing;

    -- read an object only if the caller can read its register row (RLS above applies inside the subquery)
    execute $p$create policy fund_docs_objects_read on storage.objects for select
      using (bucket_id = 'fund-documents' and exists (select 1 from public.fund_documents d where d.storage_path = storage.objects.name))$p$;
    -- write under {gp_id}/{fund_id}/… only with setup rights on that fund; objects are never updated or deleted
    execute $p$create policy fund_docs_objects_insert on storage.objects for insert
      with check (bucket_id = 'fund-documents' and public.has_permission('fund.setup.edit', split_part(name, '/', 2)))$p$;
  end if;
end $$;

-- ════════ 20261124030000_communication.sql ════════
-- Communication: Aurum's secure messaging with clients.
--
--   space    one per solution + the firm-wide "aurum" space; each has an owner
--   client   a client company (a GP, a family, an issuer…) present in one or more spaces
--   channel  belongs to a space; client_id null = Aurum internal, else shared with that client
--   direct   one-to-one / small-group conversations
--
-- Security model
--   * Message bodies are encrypted by the application (AES-256-GCM) before they reach the database.
--     Each workspace (space × client, or space-internal) has its own data key, stored in Supabase Vault;
--     comm_keys holds only the Vault reference. Keys rotate by adding a new row; old rows stay for reading.
--   * Nothing is deleted. Edits keep the previous ciphertext. Every read-relevant action is audited.
--   * A client sees only its own channels; it never learns other clients or spaces exist.
--   * Access changes requested by a client are approved by the space owner (or the Aurum admin),
--     never by the person who asked.

-- ───────────────────────── directory ─────────────────────────
create table comm_spaces (
  id         text primary key,
  name       text not null,
  owner_id   uuid not null references auth.users(id),
  firm_wide  boolean not null default false
);

create table comm_clients (
  id     text primary key,
  name   text not null,
  gp_id  text
);

create table comm_client_spaces (
  client_id text references comm_clients(id),
  space_id  text references comm_spaces(id),
  primary key (client_id, space_id)
);

create table comm_people (
  user_id        uuid primary key references auth.users(id),
  display_name   text not null,
  title          text,
  org            text not null,                              -- 'aurum' or a comm_clients.id
  is_admin       boolean not null default false,             -- Aurum platform admin: sees every space
  client_role    text check (client_role in ('admin','member','guest')),
  guest_expires  date,
  check ((org = 'aurum') = (client_role is null)),
  check ((client_role = 'guest') = (guest_expires is not null)),
  check (not is_admin or org = 'aurum')
);

create table comm_space_staff (
  space_id text references comm_spaces(id),
  user_id  uuid references comm_people(user_id),
  primary key (space_id, user_id)
);

-- ───────────────────────── keys ─────────────────────────
create table comm_keys (
  id               uuid primary key default gen_random_uuid(),
  space_id         text not null references comm_spaces(id),
  client_id        text references comm_clients(id),       -- null = the space's internal workspace / DMs use 'aurum' space
  vault_secret_id  uuid not null unique,                   -- vault.secrets.id holding the 256-bit data key
  created_at       timestamptz not null default now(),
  retired_at       timestamptz
);
create unique index comm_keys_active on comm_keys (space_id, coalesce(client_id, '')) where retired_at is null;

-- ───────────────────────── conversations ─────────────────────────
create table comm_channels (
  id          uuid primary key default gen_random_uuid(),
  space_id    text not null references comm_spaces(id),
  client_id   text references comm_clients(id),
  name        text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  topic       text,
  is_private  boolean not null default false,
  announce    boolean not null default false,
  created_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default now(),
  archived_at timestamptz,
  unique (space_id, client_id, name)
);

create table comm_channel_members (               -- private-channel members and guests
  channel_id uuid references comm_channels(id),
  user_id    uuid references comm_people(user_id),
  added_by   uuid not null references auth.users(id),
  added_at   timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table comm_directs (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create table comm_direct_members (
  direct_id uuid references comm_directs(id),
  user_id   uuid references comm_people(user_id),
  primary key (direct_id, user_id)
);

create table comm_messages (
  id          uuid primary key default gen_random_uuid(),
  channel_id  uuid references comm_channels(id),
  direct_id   uuid references comm_directs(id),
  parent_id   uuid references comm_messages(id),
  author_id   uuid not null references auth.users(id),
  key_id      uuid not null references comm_keys(id),
  nonce       bytea not null check (length(nonce) = 12),
  ciphertext  bytea not null,                       -- body ‖ 16-byte GCM tag
  meet        jsonb,                                -- {code, title, when} for Google Meet cards
  pinned      boolean not null default false,
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  check ((channel_id is null) <> (direct_id is null))
);
create index comm_messages_channel on comm_messages (channel_id, created_at);
create index comm_messages_direct on comm_messages (direct_id, created_at);
create index comm_messages_parent on comm_messages (parent_id);

create table comm_message_edits (                    -- prior versions, kept forever
  id          bigint generated always as identity primary key,
  message_id  uuid not null references comm_messages(id),
  key_id      uuid not null references comm_keys(id),
  nonce       bytea not null,
  ciphertext  bytea not null,
  replaced_at timestamptz not null default now()
);

create table comm_attachments (
  id            uuid primary key default gen_random_uuid(),
  message_id    uuid not null references comm_messages(id),
  folder        text,                                -- top folder name when uploaded as a folder
  rel_path      text not null,                       -- path inside the folder (or the file name)
  storage_path  text not null unique,                -- comm-files/{space}/{client|internal}/{message}/{rel_path}; encrypted object
  sha256        char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes    bigint not null check (size_bytes > 0),
  mime_type     text not null,
  filed_document_id uuid references fund_documents(id),  -- when filed to a fund's corporate documents
  created_at    timestamptz not null default now()
);

create table comm_reactions (
  message_id uuid references comm_messages(id),
  user_id    uuid references comm_people(user_id),
  emoji      text not null check (char_length(emoji) <= 8),
  primary key (message_id, user_id, emoji)
);

create table comm_reads (
  user_id     uuid references comm_people(user_id),
  channel_id  uuid references comm_channels(id),
  direct_id   uuid references comm_directs(id),
  read_at     timestamptz not null,
  check ((channel_id is null) <> (direct_id is null))
);
create unique index comm_reads_channel on comm_reads (user_id, channel_id) where channel_id is not null;
create unique index comm_reads_direct on comm_reads (user_id, direct_id) where direct_id is not null;

create table comm_requests (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('channel','guest','colleague')),
  space_id      text not null references comm_spaces(id),
  client_id     text not null references comm_clients(id),
  requested_by  uuid not null references comm_people(user_id),
  subject       text not null,
  detail        text,
  status        text not null default 'pending' check (status in ('pending','approved','declined')),
  decided_by    uuid references comm_people(user_id),
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  check ((status = 'pending') = (decided_by is null))
);

-- ───────────────────────── access functions ─────────────────────────
create or replace function comm_me() returns comm_people language sql stable security definer set search_path = public as $$
  select * from comm_people where user_id = auth.uid()
    and (client_role is distinct from 'guest' or guest_expires >= current_date)
$$;

create or replace function comm_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from comm_me()), false)
$$;

create or replace function comm_space_role(p_space text) returns text language sql stable security definer set search_path = public as $$
  select case
    when comm_is_admin() then 'admin'
    when exists (select 1 from comm_spaces s where s.id = p_space and s.owner_id = auth.uid()) then 'owner'
    when exists (select 1 from comm_space_staff st where st.space_id = p_space and st.user_id = auth.uid()) then 'member'
  end
$$;

create or replace function comm_can_see_channel(p_channel uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
declare ch comm_channels; me comm_people;
begin
  select * into ch from comm_channels where id = p_channel;
  me := comm_me();
  if ch.id is null or me.user_id is null then return false; end if;
  if me.org = 'aurum' then
    if comm_is_admin() then return true; end if;
    if comm_space_role(ch.space_id) is null then return false; end if;
    return not ch.is_private or exists (select 1 from comm_channel_members m where m.channel_id = ch.id and m.user_id = me.user_id);
  end if;
  if ch.client_id is distinct from me.org then return false; end if;
  if me.client_role = 'guest' or ch.is_private then
    return exists (select 1 from comm_channel_members m where m.channel_id = ch.id and m.user_id = me.user_id);
  end if;
  return true;
end $$;

create or replace function comm_in_direct(p_direct uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from comm_direct_members where direct_id = p_direct and user_id = (select user_id from comm_me()))
$$;

create or replace function comm_can_see_message(p_message uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select case when m.channel_id is not null then comm_can_see_channel(m.channel_id) else comm_in_direct(m.direct_id) end
                   from comm_messages m where m.id = p_message), false)
$$;

-- ───────────────────────── integrity triggers ─────────────────────────
-- Messages: no deletes; body changes keep the old version; author, place and time never change.
create or replace function comm_guard_message() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then raise exception 'messages cannot be deleted'; end if;
  if (new.id, new.channel_id, new.direct_id, new.parent_id, new.author_id, new.created_at)
     is distinct from (old.id, old.channel_id, old.direct_id, old.parent_id, old.author_id, old.created_at) then
    raise exception 'only the text and pin of a message may change';
  end if;
  if new.ciphertext is distinct from old.ciphertext then
    if auth.uid() is distinct from old.author_id then raise exception 'only the author can edit a message'; end if;
    insert into comm_message_edits (message_id, key_id, nonce, ciphertext) values (old.id, old.key_id, old.nonce, old.ciphertext);
    new.edited_at := now();
  end if;
  return new;
end $$;
create trigger comm_messages_guard before update or delete on comm_messages for each row execute function comm_guard_message();

-- The key used must belong to the message's workspace.
create or replace function comm_check_message_key() returns trigger language plpgsql security definer set search_path = public as $$
declare k comm_keys; ch comm_channels;
begin
  select * into k from comm_keys where id = new.key_id;
  if k.retired_at is not null then raise exception 'key % is retired', k.id; end if;
  if new.channel_id is not null then
    select * into ch from comm_channels where id = new.channel_id;
    if ch.archived_at is not null then raise exception 'channel is archived'; end if;
    if k.space_id <> ch.space_id or k.client_id is distinct from ch.client_id then raise exception 'wrong workspace key'; end if;
  elsif k.space_id <> 'aurum' or k.client_id is not null then
    raise exception 'direct messages use the firm key';
  end if;
  if new.parent_id is not null and exists (select 1 from comm_messages p where p.id = new.parent_id and p.parent_id is not null) then
    raise exception 'threads are one level deep';
  end if;
  return new;
end $$;
create trigger comm_messages_key before insert or update of key_id on comm_messages for each row execute function comm_check_message_key();

create or replace function comm_forbid_change() returns trigger language plpgsql as $$
begin raise exception '% rows are permanent', tg_table_name; end $$;
create trigger comm_edits_immutable before update or delete on comm_message_edits for each row execute function comm_forbid_change();
create trigger comm_attachments_no_delete before delete on comm_attachments for each row execute function comm_forbid_change();

-- Attachments: only the filing link may be set, once.
create or replace function comm_guard_attachment() returns trigger language plpgsql as $$
begin
  if (new.id, new.message_id, new.rel_path, new.storage_path, new.sha256, new.size_bytes, new.mime_type)
     is distinct from (old.id, old.message_id, old.rel_path, old.storage_path, old.sha256, old.size_bytes, old.mime_type)
     or old.filed_document_id is not null then
    raise exception 'attachments are immutable';
  end if;
  return new;
end $$;
create trigger comm_attachments_guard before update on comm_attachments for each row execute function comm_guard_attachment();

-- Requests: decided once, by the space owner or the admin, never by the requester.
create or replace function comm_decide_request() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status <> 'pending' then raise exception 'request already decided'; end if;
  if (new.kind, new.space_id, new.client_id, new.requested_by, new.subject, new.created_at)
     is distinct from (old.kind, old.space_id, old.client_id, old.requested_by, old.subject, old.created_at) then
    raise exception 'a request cannot be rewritten';
  end if;
  if new.decided_by = new.requested_by then raise exception 'requests are approved by someone else'; end if;
  if not exists (select 1 from comm_people p where p.user_id = new.decided_by and (p.is_admin
                   or exists (select 1 from comm_spaces s where s.id = new.space_id and s.owner_id = p.user_id))) then
    raise exception 'only the space owner or the Aurum admin can decide';
  end if;
  new.decided_at := now();
  return new;
end $$;
create trigger comm_requests_decide before update on comm_requests for each row execute function comm_decide_request();
create trigger comm_requests_no_delete before delete on comm_requests for each row execute function comm_forbid_change();

-- Audit: every message, attachment, access change and decision lands in the append-only audit log.
create or replace function comm_audit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (user_id, action, object_type, object_id, detail)
  values (auth.uid(), lower(tg_op), tg_table_name,
          coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'channel_id'),
          (to_jsonb(new) - 'ciphertext' - 'nonce'));
  return new;
end $$;
create trigger comm_audit_messages after insert or update on comm_messages for each row execute function comm_audit();
create trigger comm_audit_attachments after insert or update on comm_attachments for each row execute function comm_audit();
create trigger comm_audit_members after insert on comm_channel_members for each row execute function comm_audit();
create trigger comm_audit_channels after insert or update on comm_channels for each row execute function comm_audit();
create trigger comm_audit_requests after insert or update on comm_requests for each row execute function comm_audit();

-- ───────────────────────── row level security ─────────────────────────
alter table comm_spaces enable row level security;
alter table comm_clients enable row level security;
alter table comm_client_spaces enable row level security;
alter table comm_people enable row level security;
alter table comm_space_staff enable row level security;
alter table comm_keys enable row level security;           -- no policies: service role only
alter table comm_channels enable row level security;
alter table comm_channel_members enable row level security;
alter table comm_directs enable row level security;
alter table comm_direct_members enable row level security;
alter table comm_messages enable row level security;
alter table comm_message_edits enable row level security;
alter table comm_attachments enable row level security;
alter table comm_reactions enable row level security;
alter table comm_reads enable row level security;
alter table comm_requests enable row level security;

create policy spaces_read on comm_spaces for select using (comm_space_role(id) is not null);
create policy clients_read on comm_clients for select using ((select org from comm_me()) in ('aurum', id));
create policy client_spaces_read on comm_client_spaces for select using ((select org from comm_me()) in ('aurum', client_id));
create policy people_read on comm_people for select using (
  (select org from comm_me()) = 'aurum' or user_id = auth.uid() or org in ('aurum', (select org from comm_me())));
create policy staff_read on comm_space_staff for select using ((select org from comm_me()) = 'aurum');

create policy channels_read on comm_channels for select using (comm_can_see_channel(id));
create policy channels_create on comm_channels for insert with check (
  created_by = auth.uid() and comm_space_role(space_id) in ('admin','owner'));
create policy channel_members_read on comm_channel_members for select using (comm_can_see_channel(channel_id));
create policy channel_members_add on comm_channel_members for insert with check (
  added_by = auth.uid() and comm_space_role((select space_id from comm_channels c where c.id = channel_id)) in ('admin','owner'));

create policy directs_read on comm_directs for select using (comm_in_direct(id));
create policy direct_members_read on comm_direct_members for select using (comm_in_direct(direct_id));

create policy messages_read on comm_messages for select using (comm_can_see_message(id));
create policy messages_post on comm_messages for insert with check (
  author_id = auth.uid()
  and (case when channel_id is not null then comm_can_see_channel(channel_id)
            and (not (select announce from comm_channels c where c.id = channel_id) or comm_space_role((select space_id from comm_channels c where c.id = channel_id)) in ('admin','owner'))
       else comm_in_direct(direct_id) end));
create policy messages_edit on comm_messages for update using (author_id = auth.uid() or comm_can_see_message(id));
create policy edits_read on comm_message_edits for select using (comm_is_admin());

create policy attachments_read on comm_attachments for select using (comm_can_see_message(message_id));
create policy attachments_add on comm_attachments for insert with check (
  exists (select 1 from comm_messages m where m.id = message_id and m.author_id = auth.uid()));
create policy attachments_file on comm_attachments for update using ((select org from comm_me()) = 'aurum' and comm_can_see_message(message_id));

create policy reactions_read on comm_reactions for select using (comm_can_see_message(message_id));
create policy reactions_mine on comm_reactions for all using (user_id = auth.uid()) with check (user_id = auth.uid() and comm_can_see_message(message_id));
create policy reads_mine on comm_reads for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy requests_read on comm_requests for select using (
  requested_by = auth.uid() or comm_space_role(space_id) in ('admin','owner'));
create policy requests_create on comm_requests for insert with check (
  requested_by = auth.uid() and status = 'pending'
  and exists (select 1 from comm_people p where p.user_id = auth.uid() and p.org = client_id and p.client_role = 'admin')
  and exists (select 1 from comm_client_spaces cs where cs.client_id = comm_requests.client_id and cs.space_id = comm_requests.space_id));
create policy requests_decide on comm_requests for update using (comm_space_role(space_id) in ('admin','owner'));

-- ───────────────────────── storage ─────────────────────────
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('comm-files', 'comm-files', false, 524288000)
    on conflict (id) do nothing;
    execute $p$create policy comm_files_read on storage.objects for select
      using (bucket_id = 'comm-files' and exists (select 1 from public.comm_attachments a where a.storage_path = storage.objects.name and public.comm_can_see_message(a.message_id)))$p$;
  end if;
end $$;

-- ════════ 20261126000000_reporting_studio.sql ════════
-- Aurum Platform — quarter close and Report Studio.
-- Mirrors src/lib/reporting/store.ts (quarter closes) and src/lib/studio/store.ts (reports). Until a Supabase project is
-- connected the app keeps both in the browser; src/lib/studio/persist.ts switches to these tables when the keys exist.
--
-- Rules enforced here, not only in the interface:
--   • content changes only while a report is a draft, by someone who may prepare reports for the fund;
--   • status moves one step at a time, each step by the permission that owns it, and nobody approves a report they sent
--     for review (four eyes);
--   • versions and data snapshots are append-only; a published version is never edited (corrections open a new draft);
--   • internal comments and section reviews never reach investors;
--   • investors read only published reports written for partners, of funds they hold, and statements addressed to them.

-- ───────────────────────── Permissions (generated from src/lib/access.ts) ─────────────────────────
insert into permissions (key, area, label) values
  ('reports.prepare', 'Reporting', 'Prepare reports and quarter closes'),
  ('reports.review', 'Reporting', 'Review and approve reports'),
  ('reports.publish', 'Reporting', 'Publish reports to investors'),
  ('reports.approve_gp', 'Reporting', 'Approve reporting packages as the manager')
on conflict (key) do nothing;

insert into role_permissions (role_id, permission_key) values
  ('fund_services_head', 'reports.prepare'),
  ('fund_services_head', 'reports.review'),
  ('fund_services_head', 'reports.publish'),
  ('fund_accountant', 'reports.prepare'),
  ('gp_principal', 'reports.approve_gp')
on conflict do nothing;

-- ───────────────────────── Quarter close ─────────────────────────
create table quarter_closes (
  fund_id      text not null references funds,
  period       text not null check (period ~ '^\d{4}-Q[1-4]$'),
  status       text not null default 'preparing' check (status in ('preparing','in_review','with_gp','published')),
  -- checklist state, valuation requests, adjustments, letter blocks and sign-offs, as the app models them
  payload      jsonb not null default '{}',
  prepared_by  uuid references auth.users,
  reviewed_by  uuid references auth.users,
  gp_approved_by uuid references auth.users,
  published_at timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (fund_id, period),
  check (reviewed_by is null or reviewed_by <> prepared_by)
);
alter table quarter_closes enable row level security;

create policy closes_read on quarter_closes for select using (has_permission('fund.view', fund_id) or has_permission('reports.approve_gp', fund_id));
create policy closes_prepare on quarter_closes for insert with check (has_permission('reports.prepare', fund_id) and status = 'preparing');
create policy closes_update on quarter_closes for update
  using (status <> 'published' and (has_permission('reports.prepare', fund_id) or has_permission('reports.review', fund_id) or has_permission('reports.approve_gp', fund_id)))
  with check (
    (status = 'preparing'  and has_permission('reports.prepare', fund_id)) or
    (status = 'in_review'  and (has_permission('reports.prepare', fund_id) or has_permission('reports.review', fund_id))) or
    (status = 'with_gp'    and (has_permission('reports.review', fund_id) or has_permission('reports.approve_gp', fund_id))) or
    (status = 'published'  and has_permission('reports.publish', fund_id))
  );

-- ───────────────────────── Reports ─────────────────────────
create table reports (
  id            text primary key,
  template      text not null check (template in ('quarterly-fund','annual-fund','capital-account','portfolio-performance','family-wealth','factsheet','capital-activity','gp-management','investor-letter')),
  subject       text not null default 'fund' check (subject in ('fund','family')),
  fund_id       text references funds,          -- set for fund reports
  family_id     text,                           -- set for family reports
  investor_id   text references investors,      -- a statement addressed to one partner
  locale        text not null default 'en' check (locale in ('en','pt')),
  period        text not null check (period ~ '^\d{4}-Q[1-4]$'),
  name          text not null,
  status        text not null default 'draft' check (status in ('draft','in_review','approved','published','archived')),
  archived_from text check (archived_from in ('draft','in_review','approved','published')),
  design        jsonb not null,
  pages         jsonb not null,                 -- pages of typed blocks; figures are {{keys}}, never values
  review        jsonb not null default '{}',    -- section reviews while in review (internal)
  snapshot_id   uuid,                           -- the frozen data the report shows; null = live
  created_by    uuid not null references auth.users default auth.uid(),
  sent_by       uuid references auth.users,     -- who sent it for review (cannot approve it)
  created_at    timestamptz not null default now(),
  modified_at   timestamptz not null default now(),
  modified_by   uuid references auth.users default auth.uid(),
  check ((subject = 'fund') = (fund_id is not null)),
  check ((subject = 'family') = (family_id is not null)),
  check (investor_id is null or template = 'capital-account')
);
create index reports_fund_period on reports (fund_id, period);
alter table reports enable row level security;

-- Family reports are scoped at platform level until families have their own scope type.
create or replace function report_can(p_perm text, p_fund text) returns boolean
language sql stable as $$ select case when p_fund is null then has_permission(p_perm) else has_permission(p_perm, p_fund) end $$;

create policy reports_staff_read on reports for select
  using (report_can('fund.view', fund_id) or report_can('reports.prepare', fund_id) or report_can('reports.approve_gp', fund_id));

create policy reports_investor_read on reports for select
  using (
    status = 'published'
    and template in ('quarterly-fund','annual-fund','capital-account','capital-activity','investor-letter','factsheet')
    and fund_id in (select c.fund_id from commitments c where c.investor_id in (select my_investor_ids()))
    and (investor_id is null or investor_id in (select my_investor_ids()))
  );

create policy reports_create on reports for insert
  with check (status = 'draft' and created_by = auth.uid() and report_can('reports.prepare', fund_id));

create policy reports_update on reports for update
  using (report_can('reports.prepare', fund_id) or report_can('reports.review', fund_id) or report_can('reports.publish', fund_id))
  with check (true);  -- the transition trigger below decides what a change may be

-- Status moves and content locks.
create or replace function check_report_change() returns trigger language plpgsql as $$
declare
  content_changed boolean := new.pages is distinct from old.pages or new.design is distinct from old.design
                             or new.name is distinct from old.name or new.locale is distinct from old.locale
                             or new.investor_id is distinct from old.investor_id;
begin
  if new.id <> old.id or new.template <> old.template or new.fund_id is distinct from old.fund_id
     or new.family_id is distinct from old.family_id or new.period <> old.period or new.created_by <> old.created_by then
    raise exception 'A report''s template, subject and period are fixed; duplicate it instead';
  end if;

  if content_changed and not (old.status = 'draft' and new.status = 'draft' and report_can('reports.prepare', old.fund_id)) then
    raise exception 'Report content can only change in draft, by someone who prepares reports';
  end if;

  if new.status <> old.status then
    if not (
      (old.status = 'draft'     and new.status = 'in_review' and report_can('reports.prepare', old.fund_id) and new.snapshot_id is not null) or
      (old.status = 'in_review' and new.status = 'draft'     and (report_can('reports.prepare', old.fund_id) or report_can('reports.review', old.fund_id))) or
      (old.status = 'in_review' and new.status = 'approved'  and report_can('reports.review', old.fund_id) and old.sent_by is distinct from auth.uid()) or
      (old.status = 'approved'  and new.status = 'published' and report_can('reports.publish', old.fund_id)) or
      (old.status = 'approved'  and new.status = 'draft'     and (report_can('reports.prepare', old.fund_id) or report_can('reports.review', old.fund_id))) or
      (old.status = 'published' and new.status = 'draft'     and report_can('reports.prepare', old.fund_id)) or   -- a correction
      (new.status = 'archived'  and report_can('reports.prepare', old.fund_id) and new.archived_from = old.status) or
      (old.status = 'archived'  and new.status = old.archived_from and report_can('reports.prepare', old.fund_id))
    ) then
      raise exception 'Report status cannot move from % to % for this user', old.status, new.status;
    end if;
    if new.status = 'in_review' then new.sent_by := auth.uid(); end if;
  elsif old.status in ('approved','published','archived') and new.snapshot_id is distinct from old.snapshot_id then
    raise exception 'The data of an approved or published report is frozen';
  end if;

  new.modified_at := now();
  new.modified_by := auth.uid();
  return new;
end $$;
create trigger report_change before update on reports for each row execute function check_report_change();

-- Reports are archived, never deleted.
create or replace function forbid_report_delete() returns trigger language plpgsql as $$
begin raise exception 'Reports are archived, not deleted'; end $$;
create trigger report_no_delete before delete on reports for each row execute function forbid_report_delete();

-- ───────────────────────── Snapshots and versions (append-only) ─────────────────────────
create table report_snapshots (
  id         uuid primary key default gen_random_uuid(),
  report_id  text not null references reports,
  data       jsonb not null,                    -- the ReportData the report was reviewed or published on
  taken_at   timestamptz not null default now(),
  taken_by   uuid not null references auth.users default auth.uid()
);
alter table reports add constraint reports_snapshot_fk foreign key (snapshot_id) references report_snapshots;

create table report_versions (
  report_id  text not null references reports,
  n          int not null,
  status     text not null check (status in ('draft','in_review','approved','published','archived')),
  note       text not null,
  snapshot_id uuid references report_snapshots,
  pages      jsonb,                             -- the content as approved or published
  at         timestamptz not null default now(),
  by_user    uuid not null references auth.users default auth.uid(),
  primary key (report_id, n)
);

create or replace function forbid_history_change() returns trigger language plpgsql as $$
begin raise exception 'Report history is append-only'; end $$;
create trigger snapshots_append_only before update or delete on report_snapshots for each row execute function forbid_history_change();
create trigger versions_append_only before update or delete on report_versions for each row execute function forbid_history_change();

alter table report_snapshots enable row level security;
alter table report_versions enable row level security;

create policy snapshots_read on report_snapshots for select using (exists (select 1 from reports r where r.id = report_id));  -- RLS on reports applies
create policy snapshots_write on report_snapshots for insert
  with check (taken_by = auth.uid() and exists (select 1 from reports r where r.id = report_id and report_can('reports.prepare', r.fund_id)));
create policy versions_read on report_versions for select
  using (exists (select 1 from reports r where r.id = report_id and (report_can('fund.view', r.fund_id) or report_can('reports.prepare', r.fund_id))));
create policy versions_write on report_versions for insert
  with check (by_user = auth.uid() and exists (select 1 from reports r where r.id = report_id
    and (report_can('reports.prepare', r.fund_id) or report_can('reports.review', r.fund_id) or report_can('reports.publish', r.fund_id))));

-- ───────────────────────── Internal comments (never published) ─────────────────────────
create table report_comments (
  id          uuid primary key default gen_random_uuid(),
  report_id   text not null references reports,
  page_id     text not null,
  block_id    text not null,
  parent_id   uuid references report_comments,  -- replies
  author      uuid not null references auth.users default auth.uid(),
  body        text not null check (length(body) between 1 and 4000),
  resolved_at timestamptz,
  resolved_by uuid references auth.users,
  created_at  timestamptz not null default now()
);
alter table report_comments enable row level security;

create policy comments_read on report_comments for select
  using (exists (select 1 from reports r where r.id = report_id
    and (report_can('reports.prepare', r.fund_id) or report_can('reports.review', r.fund_id) or report_can('reports.publish', r.fund_id))));
create policy comments_write on report_comments for insert
  with check (author = auth.uid() and exists (select 1 from reports r where r.id = report_id
    and (report_can('reports.prepare', r.fund_id) or report_can('reports.review', r.fund_id))));
create policy comments_resolve on report_comments for update
  using (exists (select 1 from reports r where r.id = report_id and (report_can('reports.prepare', r.fund_id) or report_can('reports.review', r.fund_id))))
  with check (resolved_by = auth.uid());

-- Only resolving changes a comment; its text and author stay as written.
create or replace function check_comment_change() returns trigger language plpgsql as $$
begin
  if new.body <> old.body or new.author <> old.author or new.report_id <> old.report_id or new.block_id <> old.block_id then
    raise exception 'Comments are not edited; reply instead';
  end if;
  return new;
end $$;
create trigger comment_change before update on report_comments for each row execute function check_comment_change();
create trigger comments_no_delete before delete on report_comments for each row execute function forbid_history_change();

-- ════════ 20261130000000_signin_and_status.sql ════════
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

-- ════════ 20261201000000_compliance_desk.sql ════════
-- Compliance desk, records, calendar and legal holds (1 Dec 2026)
--
-- Moves what the Compliance room and Workflow kept in each browser into the shared database:
--   desk_items / desk_steps   the approval queue: onboarding and new companies (approve / deny);
--                             capital calls, NAV, distributions, reports (prepared → second review → GP approval → release)
--   compliance_records        what was released or decided, with every step and who did it. Append-only.
--   compliance_dates          the Compliance calendar, including dates the team adds
--   comm_holds                legal holds on Concourse conversations
--
-- Every change goes through the desk_* functions below, which check who may act, keep the order of the steps,
-- write the record and the audit log in one transaction. Nobody edits the queue tables directly except an
-- administrator loading the sample queue.
--
-- Run it once in Supabase → SQL Editor, after setup.sql. Safe to run again.

-- ───────────────────────── People: two more roles and the organisation ─────────────────────────
alter type app_role add value if not exists 'staff_compliance';
alter type app_role add value if not exists 'gp_signatory';
alter table profiles add column if not exists org text;  -- 'aurum' for staff; the sponsor's id (e.g. 'strlex') for a GP signatory

create or replace function my_role() returns text language sql stable security definer set search_path = public as $$
  select role::text from profiles where user_id = auth.uid();
$$;
create or replace function my_name() returns text language sql stable security definer set search_path = public as $$
  select full_name from profiles where user_id = auth.uid();
$$;
create or replace function my_org() returns text language sql stable security definer set search_path = public as $$
  select org from profiles where user_id = auth.uid();
$$;
-- Releases and decisions belong to Compliance; the platform administrator can also act.
create or replace function is_compliance() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('staff_admin', 'staff_compliance'), false);
$$;

-- ───────────────────────── The queue ─────────────────────────
create table if not exists desk_items (
  id            text primary key,
  kind          text not null check (kind in ('onboarding', 'formation', 'call', 'nav', 'distribution', 'report')),
  mode          text not null check (mode in ('decide', 'release')),
  title         text not null,
  subject       text not null,
  client        text not null default '',
  client_org    text,                       -- the sponsor whose signatory gives GP approval
  href          text not null default '',
  submitted     date,
  due           date not null,
  status        text not null default 'open' check (status in ('open', 'approved', 'denied', 'released', 'returned')),
  documents     text[] not null default '{}',
  recipients    text,
  decision_by   text,
  decision_at   timestamptz,
  decision_note text,
  created_at    timestamptz not null default now()
);

create table if not exists desk_steps (
  item_id  text not null references desk_items on delete cascade,
  position int  not null,
  step     text not null check (step in ('prepared', 'review', 'gp', 'release', 'decision')),
  label    text not null,
  owner    text not null,                  -- who is expected to act; replaced by who did act
  org      text not null default '',
  state    text not null check (state in ('done', 'current', 'todo')),
  done_by  uuid references auth.users,
  at       timestamptz,
  note     text,
  primary key (item_id, position)
);

create table if not exists compliance_records (
  id          uuid primary key default gen_random_uuid(),
  item_id     text,
  kind        text not null,
  title       text not null,
  subject     text not null,
  client      text not null default '',
  outcome     text not null check (outcome in ('Issued', 'Approved', 'Denied')),
  at          timestamptz not null default now(),
  steps       jsonb not null,
  documents   text[] not null default '{}',
  recipients  text,
  href        text not null default '',
  note        text,
  sample      boolean not null default false,
  recorded_by uuid default auth.uid()
);

create or replace function forbid_record_change() returns trigger language plpgsql as $$
begin raise exception 'Compliance records cannot be changed or deleted'; end $$;
drop trigger if exists compliance_records_immutable on compliance_records;
create trigger compliance_records_immutable before update or delete on compliance_records
  for each row execute function forbid_record_change();

create table if not exists compliance_dates (
  id          text primary key default gen_random_uuid()::text,
  title       text not null,
  due         date not null,
  entity      text not null default '',
  authority   text not null default '',
  owner       text not null default '',
  recurrence  text not null default 'One-off',
  status      text not null default 'Upcoming' check (status in ('Upcoming', 'In progress', 'Filed', 'Overdue')),
  sample      boolean not null default false,
  removed     boolean not null default false,   -- dates are never deleted, only taken off the calendar
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  filed_by    uuid references auth.users,
  filed_at    timestamptz
);

create table if not exists comm_holds (
  group_id  text primary key,                   -- a channel, matter or conversation id
  placed_by uuid default auth.uid(),
  placed_at timestamptz not null default now()
);

-- ───────────────────────── Who sees what ─────────────────────────
alter table desk_items enable row level security;
alter table desk_steps enable row level security;
alter table compliance_records enable row level security;
alter table compliance_dates enable row level security;
alter table comm_holds enable row level security;

-- Staff see the whole queue; a GP signatory sees only items of their own sponsor.
drop policy if exists desk_items_read on desk_items;
create policy desk_items_read on desk_items for select using (is_staff() or (my_role() = 'gp_signatory' and client_org = my_org()));
drop policy if exists desk_steps_read on desk_steps;
create policy desk_steps_read on desk_steps for select using (exists (select 1 from desk_items i where i.id = item_id));
-- Loading the sample queue: administrator only. Every other change goes through the functions.
drop policy if exists desk_items_admin on desk_items;
create policy desk_items_admin on desk_items for insert with check (my_role() = 'staff_admin');
drop policy if exists desk_steps_admin on desk_steps;
create policy desk_steps_admin on desk_steps for insert with check (my_role() = 'staff_admin');

drop policy if exists records_read on compliance_records;
create policy records_read on compliance_records for select using (is_staff());
drop policy if exists records_sample on compliance_records;
create policy records_sample on compliance_records for insert with check (my_role() = 'staff_admin' and sample);

drop policy if exists dates_read on compliance_dates;
create policy dates_read on compliance_dates for select using (is_staff());
drop policy if exists dates_add on compliance_dates;
create policy dates_add on compliance_dates for insert with check (is_staff());
drop policy if exists dates_update on compliance_dates;
create policy dates_update on compliance_dates for update using (is_staff()) with check (is_staff());

drop policy if exists holds_read on comm_holds;
create policy holds_read on comm_holds for select using (is_staff());
drop policy if exists holds_place on comm_holds;
create policy holds_place on comm_holds for insert with check (is_compliance());
drop policy if exists holds_lift on comm_holds;
create policy holds_lift on comm_holds for delete using (is_compliance());

-- Compliance reads the whole audit log.
drop policy if exists read_audit_compliance on audit_log;
create policy read_audit_compliance on audit_log for select using (is_compliance());

-- ───────────────────────── Moving an item along ─────────────────────────
create or replace function desk_audit(p_action text, p_item text, p_detail jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into audit_log (user_id, action, object_type, object_id, detail) values (auth.uid(), p_action, 'desk_item', p_item, p_detail);
$$;

create or replace function desk_file(p_item text, p_outcome text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare i desk_items;
begin
  select * into i from desk_items where id = p_item;
  insert into compliance_records (item_id, kind, title, subject, client, outcome, steps, documents, recipients, href, note, recorded_by)
  values (i.id, i.kind, i.title, i.subject, i.client, p_outcome,
          (select jsonb_agg(jsonb_build_object('id', step, 'label', label, 'owner', owner, 'org', org, 'state', state, 'at', at, 'note', note) order by position)
             from desk_steps where item_id = i.id),
          i.documents, i.recipients, i.href, p_note, auth.uid());
end $$;

-- Completes the current step when it is preparation, second review or GP approval.
create or replace function desk_complete(p_item text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  s desk_steps;
  i desk_items;
begin
  select * into i from desk_items where id = p_item for update;
  if i.id is null or i.status <> 'open' then raise exception 'This item is not open'; end if;
  select * into s from desk_steps where item_id = p_item and state = 'current';
  if s.step not in ('prepared', 'review', 'gp') then raise exception 'This step is decided in Compliance'; end if;
  if s.step = 'gp' then
    if not (is_staff() or (my_role() = 'gp_signatory' and my_org() = i.client_org)) then raise exception 'Only the sponsor''s signatory can approve'; end if;
  elsif not is_staff() then
    raise exception 'Only the firm''s staff can complete this step';
  end if;
  -- Four eyes: the second review is never by the person who prepared it.
  if s.step = 'review' and exists (select 1 from desk_steps where item_id = p_item and step = 'prepared' and done_by = auth.uid()) then
    raise exception 'The second review must be by someone other than the preparer';
  end if;
  update desk_steps set state = 'done', at = now(), done_by = auth.uid(), owner = coalesce(my_name(), owner), note = p_note
    where item_id = p_item and position = s.position;
  update desk_steps set state = 'current' where item_id = p_item and position = s.position + 1;
  perform desk_audit('Completed ' || s.label, p_item, jsonb_build_object('note', p_note));
end $$;

create or replace function desk_release(p_item text) returns void
language plpgsql security definer set search_path = public as $$
declare s desk_steps;
begin
  if not is_compliance() then raise exception 'Only Compliance can release'; end if;
  select * into s from desk_steps where item_id = p_item and state = 'current';
  if s.step is distinct from 'release' then raise exception 'Every earlier step must be done first'; end if;
  if exists (select 1 from desk_steps where item_id = p_item and step in ('prepared', 'review') and done_by = auth.uid()) then
    raise exception 'Compliance cannot release what it prepared or reviewed';
  end if;
  update desk_steps set state = 'done', at = now(), done_by = auth.uid(), owner = coalesce(my_name(), owner) where item_id = p_item and position = s.position;
  update desk_items set status = 'released', decision_by = my_name(), decision_at = now() where id = p_item;
  perform desk_file(p_item, 'Issued', null);
  perform desk_audit('Released', p_item);
end $$;

create or replace function desk_decide(p_item text, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare s desk_steps;
begin
  if not is_compliance() then raise exception 'Only Compliance can decide'; end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then raise exception 'A denial needs a reason'; end if;
  select * into s from desk_steps where item_id = p_item and state = 'current';
  if s.step is distinct from 'decision' then raise exception 'The file is not ready for a decision'; end if;
  update desk_steps set state = 'done', at = now(), done_by = auth.uid(), owner = coalesce(my_name(), owner), note = p_reason where item_id = p_item and position = s.position;
  update desk_items set status = case when p_approve then 'approved' else 'denied' end, decision_by = my_name(), decision_at = now(), decision_note = p_reason where id = p_item;
  perform desk_file(p_item, case when p_approve then 'Approved' else 'Denied' end, p_reason);
  perform desk_audit(case when p_approve then 'Approved' else 'Denied' end, p_item, jsonb_build_object('reason', p_reason));
end $$;

-- Back to the preparer with what needs to change; the chain starts again.
create or replace function desk_return(p_item text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_compliance() then raise exception 'Only Compliance can return an item'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say what needs to change'; end if;
  update desk_steps set state = case when position = 0 then 'current' else 'todo' end, at = null, done_by = null where item_id = p_item;
  update desk_items set decision_by = my_name(), decision_at = now(), decision_note = 'Returned: ' || p_reason where id = p_item;
  perform desk_audit('Returned', p_item, jsonb_build_object('reason', p_reason));
end $$;

grant execute on function desk_complete(text, text), desk_release(text), desk_decide(text, boolean, text), desk_return(text, text), my_role(), my_name(), my_org(), is_compliance() to authenticated;
revoke execute on function desk_file(text, text, text), desk_audit(text, text, jsonb) from public, anon, authenticated;

-- What the app reads to know whether the database holds the queue yet.
create or replace function platform_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tables', (select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'),
    'policies', (select count(*) from pg_policies where schemaname = 'public'),
    'setup', '2026-11-30',
    'compliance_desk', to_regclass('public.desk_items') is not null
  );
$$;
grant execute on function platform_status() to anon, authenticated;

-- ════════ 20261201010000_access_grants.sql ════════
-- Access for signed-in people (1 Dec 2026)
--
-- This Supabase project does not give signed-in users access to tables by default, so the app could not read even
-- your own profile. Before granting anything, row-level security is switched on for every table that did not have
-- it yet; a table with security on and no rule for a person returns nothing to that person. Then each table gets only
-- the access the app needs, and the rules (policies) decide which rows.
--
-- Safe to run again.

-- 1. Row-level security on, everywhere.
alter table profiles enable row level security;
alter table accounts enable row level security;
alter table capital_call_items enable row level security;
alter table equalizations enable row level security;
alter table fund_closes enable row level security;
alter table investor_users enable row level security;
alter table lpa_review_documents enable row level security;
alter table permissions enable row level security;
alter table role_permissions enable row level security;
alter table roles enable row level security;
alter table transfers enable row level security;
alter table valuations enable row level security;

-- 2. Profiles: everyone reads their own; staff read everyone's (names in the audit log and the queue).
--    Nobody changes a profile from the app: roles are given in Supabase by an administrator.
drop policy if exists profiles_self_read on profiles;
create policy profiles_self_read on profiles for select using (user_id = auth.uid());
drop policy if exists profiles_staff_read on profiles;
create policy profiles_staff_read on profiles for select using (is_staff());

-- 3. Only the access the app uses. What each person sees is still decided by the policies.
grant usage on schema public to authenticated;
grant select on profiles to authenticated;
grant select, insert on desk_items, desk_steps to authenticated;
grant select, insert on compliance_records to authenticated;
grant select, insert, update on compliance_dates to authenticated;
grant select, insert, delete on comm_holds to authenticated;
grant select, insert on audit_log to authenticated;

-- ════════ 20261201020000_plans.sql ════════
-- Workflow plans on the shared database (1 Dec 2026)
--
-- Works the way monday.com boards do:
--   · the project manager (platform administrator) creates plans and folders and edits everything in them;
--   · the person a task is assigned to updates their own task: status, updates (comments) and files;
--   · staff see every plan; a sponsor's people see the plans their firm is a party to.
-- An assigned task shows in the owner's My work and Open tasks because everyone reads the same plans.
--
-- Run after the compliance desk and access updates. Safe to run again.

create table if not exists plan_folders (
  id       text primary key,
  name     text not null,
  solution text not null,
  parent   text references plan_folders on delete cascade
);

create table if not exists plans (
  id         text primary key,
  solution   text not null,
  folder     text references plan_folders on delete set null,
  name       text not null,
  vehicle    text not null default '',
  owner      text not null default '',
  parties    jsonb not null default '[]',   -- [{ id, name, contact, color }]
  rows       jsonb not null default '[]',   -- topics and tasks, as the plan sheet shows them
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table plan_folders enable row level security;
alter table plans enable row level security;

create or replace function is_project_manager() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(my_role() = 'staff_admin', false);
$$;

drop policy if exists plans_read on plans;
create policy plans_read on plans for select using (is_staff() or (my_org() is not null and parties @> jsonb_build_array(jsonb_build_object('id', my_org()))));
drop policy if exists plans_manage on plans;
create policy plans_manage on plans for all using (is_project_manager()) with check (is_project_manager());

drop policy if exists folders_read on plan_folders;
create policy folders_read on plan_folders for select using (is_staff() or my_role() = 'gp_signatory');
drop policy if exists folders_manage on plan_folders;
create policy folders_manage on plan_folders for all using (is_project_manager()) with check (is_project_manager());

grant select, insert, update, delete on plans, plan_folders to authenticated;

-- "Luca Ott (Aurum)" and "Luca Ott" are the same person.
create or replace function plan_person(p text) returns text language sql immutable as $$
  select lower(trim(regexp_replace(coalesce(p, ''), '\s*\(.*\)\s*$', '')));
$$;

-- The owner of a task updates it: status, a comment, file names. Nothing else, and only their own tasks.
create or replace function plan_update_task(p_plan text, p_row text, p_status text default null, p_comment text default null, p_files text[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  pl plans;
  r jsonb;
  i int;
  me text := my_name();
begin
  select * into pl from plans where id = p_plan for update;
  if pl.id is null then raise exception 'Plan not found'; end if;
  select ord - 1, elem into i, r from jsonb_array_elements(pl.rows) with ordinality as t(elem, ord) where elem ->> 'id' = p_row;
  if r is null then raise exception 'Task not found'; end if;
  if not is_project_manager() and plan_person(r ->> 'owner') <> plan_person(me) then
    raise exception 'Only the task''s owner or the project manager can update it';
  end if;
  if p_status is not null then
    if p_status not in ('Not started', 'In progress', 'Completed', 'Blocked', 'On hold') then raise exception 'Unknown status'; end if;
    r := jsonb_set(r, '{status}', to_jsonb(p_status));
  end if;
  if coalesce(trim(p_comment), '') <> '' then
    r := jsonb_set(r, '{comments}', jsonb_build_array(jsonb_build_object('by', me, 'at', now(), 'text', trim(p_comment))) || coalesce(r -> 'comments', '[]'));
  end if;
  if p_files is not null and array_length(p_files, 1) > 0 then
    r := jsonb_set(r, '{files}', coalesce(r -> 'files', '[]') || to_jsonb(p_files));
  end if;
  update plans set rows = jsonb_set(rows, array[i::text], r), updated_at = now(), updated_by = auth.uid() where id = p_plan;
  insert into audit_log (user_id, action, object_type, object_id, detail)
  values (auth.uid(), 'Updated task ' || p_row, 'plan', p_plan, jsonb_build_object('status', p_status, 'comment', p_comment, 'files', p_files));
end $$;

grant execute on function plan_update_task(text, text, text, text, text[]), is_project_manager() to authenticated;

create or replace function platform_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tables', (select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'),
    'policies', (select count(*) from pg_policies where schemaname = 'public'),
    'setup', '2026-11-30',
    'compliance_desk', to_regclass('public.desk_items') is not null,
    'plans', to_regclass('public.plans') is not null
  );
$$;
grant execute on function platform_status() to anon, authenticated;

-- ════════ 20261201030000_people.sql ════════
-- People on the platform (1 Dec 2026)
--
-- A profile now says who the person is, not only their staff role:
--   party      employee · gp · lp · tenant · client
--   org        their firm: 'aurum', a sponsor ('strlex'), a tenant ('mapahex'), a family or company
--   tenant_id  clients of a multi-family office tenant: which tenant serves them (empty = Aurum's own client)
--   investor_id investors: the investor record they act for
--   hexas      an explicit list of Hexa rooms and solutions; empty = the defaults for their party
--   title      what the app shows under their name
--
-- Safe to run again.

alter type app_role add value if not exists 'tenant_member';
alter type app_role add value if not exists 'client_member';

alter table profiles add column if not exists party text check (party in ('employee', 'gp', 'lp', 'tenant', 'client'));
alter table profiles add column if not exists tenant_id text;
alter table profiles add column if not exists investor_id text;
alter table profiles add column if not exists hexas text[];
alter table profiles add column if not exists title text;

-- ════════ 20261201040000_organizations.sql ════════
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

-- ════════ 20261202000000_bank_connections.sql ════════
-- Bank connections through Stripe Financial Connections (2 Dec 2026)
--
-- A family (or the firm on its behalf) connects bank accounts with Stripe's own window; the platform keeps a copy of each
-- account, its latest balance and its transactions. The Stripe secret key lives only on the server; Stripe's ids are not
-- secrets on their own.
--
--   bank_holders       the Stripe customer that holds an organisation's connected accounts
--   linked_accounts      each connected account: institution, name, last four digits, latest balance
--   linked_transactions  transactions from the bank, kept for the family's view
--
-- Who sees what: the family's own people, its tenant's team when it is a tenant's client, and the firm's staff.
-- Safe to run again.

create or replace function can_see_org(p_org text) returns boolean language sql stable security definer set search_path = public as $$
  select is_staff()
      or p_org = my_org()
      or exists (select 1 from organizations o where o.id = p_org and o.tenant_id is not null and o.tenant_id = my_org());
$$;
grant execute on function can_see_org(text) to authenticated;

create table if not exists bank_holders (
  org             text primary key,
  stripe_customer text not null,
  created_at      timestamptz not null default now()
);

create table if not exists linked_accounts (
  id              text primary key,              -- Stripe's account id (fca_…)
  org             text not null,
  institution     text not null default '',
  display_name    text not null default '',
  last4           text not null default '',
  category        text not null default '',      -- cash, credit, investment, other
  subcategory     text not null default '',      -- checking, savings, credit_card, …
  status          text not null default 'active',
  currency        text not null default 'usd',
  current_balance numeric,                       -- in the account's currency, not cents
  available_balance numeric,
  balance_at      timestamptz,
  transactions_at timestamptz,
  connected_by    uuid default auth.uid(),
  connected_at    timestamptz not null default now()
);

create table if not exists linked_transactions (
  id           text primary key,                 -- Stripe's transaction id (fctxn_…)
  account_id   text not null references linked_accounts on delete cascade,
  org          text not null,
  amount       numeric not null,                 -- negative = money out
  currency     text not null default 'usd',
  description  text not null default '',
  status       text not null default 'posted',
  transacted_at timestamptz not null
);
create index if not exists linked_transactions_by_account on linked_transactions (account_id, transacted_at desc);

alter table bank_holders enable row level security;
alter table linked_accounts enable row level security;
alter table linked_transactions enable row level security;

drop policy if exists holders_rw on bank_holders;
create policy holders_rw on bank_holders for all using (can_see_org(org)) with check (can_see_org(org));
drop policy if exists accounts_rw on linked_accounts;
create policy accounts_rw on linked_accounts for all using (can_see_org(org)) with check (can_see_org(org));
drop policy if exists transactions_rw on linked_transactions;
create policy transactions_rw on linked_transactions for all using (can_see_org(org)) with check (can_see_org(org));

grant select, insert, update on bank_holders, linked_accounts, linked_transactions to authenticated;
grant delete on linked_transactions to authenticated;

-- ════════ 20261202010000_bank_accounts_by_fund.sql ════════
-- Bank accounts for funds (2 Dec 2026)
--
-- A GP connects its funds' operating accounts the same way a family connects its own: the account belongs to the GP's
-- organisation, and is labelled with the fund or vehicle it serves. The GP's people and the firm's staff see them.
-- Safe to run again.

alter table linked_accounts add column if not exists fund text;
create index if not exists linked_accounts_by_org_fund on linked_accounts (org, fund);

-- ════════ 20261202020000_billing.sql ════════
-- Billing through Stripe: Multi-Family Office subscriptions and Corporate Solution formation payments (2 Dec 2026)
--
--   billing_services     Aurum's price list: services with an amount, and a billing interval for subscriptions
--   payments             every Stripe Checkout started from the platform, and whether Stripe confirmed it
--   formation_requests   company formation requests from the public form, with their quote and payment
--
-- Payment status is written only by the platform's server after it has checked with Stripe (it uses the server-only
-- secret key, never the browser), so nobody can mark their own payment as paid. Safe to run again.

create table if not exists billing_services (
  id          text primary key default gen_random_uuid()::text,
  solution    text not null check (solution in ('multi-family', 'corporate')),
  name        text not null,
  description text not null default '',
  amount      numeric not null check (amount > 0),
  currency    text not null default 'usd',
  interval    text check (interval in ('month', 'quarter', 'year')),   -- empty = one-off
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists payments (
  id                  uuid primary key default gen_random_uuid(),
  org                 text,                        -- the family or client; empty for a public formation request
  service_id          text references billing_services on delete set null,
  solution            text not null,
  description         text not null,
  amount              numeric not null,
  currency            text not null default 'usd',
  mode                text not null check (mode in ('payment', 'subscription')),
  status              text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'canceled')),
  email               text,
  reference           jsonb not null default '{}',
  stripe_session      text unique,
  stripe_customer     text,
  stripe_subscription text,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  paid_at             timestamptz
);
create index if not exists payments_by_org on payments (org, created_at desc);

create table if not exists formation_requests (
  ref          text primary key,
  company      text not null,
  jurisdiction text not null,
  entity_type  text not null,
  email        text not null,
  client_name  text not null default '',
  total        numeric not null,
  pay_method   text not null check (pay_method in ('wire', 'card')),
  status       text not null default 'Received',
  draft        jsonb not null,
  payment_id   uuid references payments on delete set null,
  org          text,                               -- the client, when a signed-in client asked
  created_at   timestamptz not null default now()
);

alter table billing_services enable row level security;
alter table payments enable row level security;
alter table formation_requests enable row level security;

-- The price list: anyone signed in can read it; the platform administrator keeps it.
drop policy if exists services_read on billing_services;
create policy services_read on billing_services for select using (auth.uid() is not null);
drop policy if exists services_admin on billing_services;
create policy services_admin on billing_services for all using (my_role() = 'staff_admin') with check (my_role() = 'staff_admin');
grant select, insert, update on billing_services to authenticated;

-- Payments: staff see all; a family or company sees its own. No one writes from the browser.
drop policy if exists payments_read on payments;
create policy payments_read on payments for select using (is_staff() or (org is not null and can_see_org(org)));
grant select on payments to authenticated;

-- Formation requests: the firm's staff, and the client who asked.
drop policy if exists formations_read on formation_requests;
create policy formations_read on formation_requests for select using (is_staff() or (org is not null and can_see_org(org)));
grant select on formation_requests to authenticated;

-- ════════ 20261202030000_billing_server_grants.sql ════════
-- The payment routes run on the server with the database's secret (service_role) key. This project grants no table
-- access by default, so the server key needs it spelled out, limited to the tables billing uses.
grant usage on schema public to service_role;
grant select, insert, update on public.billing_services, public.payments, public.formation_requests, public.bank_holders to service_role;
grant select, insert on public.audit_log to service_role;

-- ════════ 20261202040000_formation_transfers.sql ════════
-- Company formations paid by bank transfer: Stripe never sees the money, so the firm records it. Only the platform
-- administrator and accounting staff can, once per request; it adds a paid entry to payments so Treasury's totals hold,
-- and writes the audit log. Nothing else about a payment can be changed from the browser.
create or replace function formation_transfer_received(p_ref text, p_amount numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  f formation_requests;
  pid uuid;
begin
  if coalesce(my_role()::text, '') not in ('staff_admin', 'staff_accounting') then
    raise exception 'Only the administrator or accounting can record a transfer';
  end if;
  select * into f from formation_requests where ref = p_ref for update;
  if not found then raise exception 'No formation request %', p_ref; end if;
  if f.pay_method <> 'wire' then raise exception 'This request is paid by card through Stripe'; end if;
  if f.payment_id is not null then raise exception 'A transfer is already recorded for %', p_ref; end if;
  if p_amount is not null and p_amount <= 0 then raise exception 'Enter the amount received'; end if;
  insert into payments (org, solution, description, amount, currency, mode, status, email, reference, created_by, paid_at)
  values (f.org, 'corporate', 'Company formation — ' || f.company, coalesce(p_amount, f.total), 'usd', 'payment', 'paid', f.email,
          jsonb_build_object('formation', f.ref, 'method', 'transfer'), auth.uid(), now())
  returning id into pid;
  update formation_requests set payment_id = pid, status = 'Paid' where ref = p_ref;
  insert into audit_log (user_id, action, object_type, object_id, detail)
  values (auth.uid(), 'Transfer recorded: ' || f.company, 'payment', pid::text, jsonb_build_object('formation', f.ref, 'amount', coalesce(p_amount, f.total)));
  return pid;
end $$;
revoke all on function formation_transfer_received(text, numeric) from public;
grant execute on function formation_transfer_received(text, numeric) to authenticated;

-- ════════ 20261202050000_stripe_webhook.sql ════════
-- Stripe tells the platform about payments directly (a webhook), so renewals, failed charges, cancellations and
-- refunds are recorded without anyone opening Treasury. Only the server writes these columns.
alter table payments add column if not exists stripe_invoice text unique;          -- a subscription renewal's invoice
alter table payments add column if not exists stripe_payment_intent text;           -- to match refunds
alter table payments add column if not exists subscription_status text;             -- on the row that started a subscription
create index if not exists payments_by_subscription on payments (stripe_subscription);
create index if not exists payments_by_intent on payments (stripe_payment_intent);

alter table payments drop constraint if exists payments_mode_check;
alter table payments add constraint payments_mode_check check (mode in ('payment', 'subscription', 'renewal'));
alter table payments drop constraint if exists payments_status_check;
alter table payments add constraint payments_status_check check (status in ('pending', 'paid', 'failed', 'canceled', 'refunded'));

-- Each Stripe event is handled once, even when Stripe sends it again.
create table if not exists stripe_events (
  id          text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);
alter table stripe_events enable row level security;
grant select, insert, delete on stripe_events to service_role;

-- ════════ 20261202060000_fund_register.sql ════════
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

-- ════════ 20261203010000_email_log.sql ════════
-- Every email the platform sends, kept as a record: who it went to, what it was about, and whether it was accepted
-- for delivery. Only the server writes it; staff read it (compliance keeps it with the communications record).
create table if not exists email_log (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null,                    -- payment_page, formation_received, payment_received, test, …
  to_address  text not null,
  subject     text not null,
  org         text,
  object_type text,
  object_id   text,
  status      text not null check (status in ('sent', 'failed')),
  provider_id text,                             -- Resend's id for the message
  error       text,
  sent_by     uuid references auth.users,
  created_at  timestamptz not null default now()
);
create index if not exists email_log_recent on email_log (created_at desc);
alter table email_log enable row level security;
drop policy if exists email_log_read on email_log;
create policy email_log_read on email_log for select using (is_staff());
grant select on email_log to authenticated;
grant select, insert on email_log to service_role;
