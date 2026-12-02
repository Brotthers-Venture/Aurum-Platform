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
