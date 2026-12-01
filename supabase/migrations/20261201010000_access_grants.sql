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
