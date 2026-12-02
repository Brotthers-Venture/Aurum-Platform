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
