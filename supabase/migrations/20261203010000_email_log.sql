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
