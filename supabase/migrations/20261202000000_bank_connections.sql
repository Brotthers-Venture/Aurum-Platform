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
