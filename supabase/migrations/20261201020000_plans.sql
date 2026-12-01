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
