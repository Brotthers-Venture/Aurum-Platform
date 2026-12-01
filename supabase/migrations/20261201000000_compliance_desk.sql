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
