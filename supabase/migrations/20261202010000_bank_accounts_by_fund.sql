-- Bank accounts for funds (2 Dec 2026)
--
-- A GP connects its funds' operating accounts the same way a family connects its own: the account belongs to the GP's
-- organisation, and is labelled with the fund or vehicle it serves. The GP's people and the firm's staff see them.
-- Safe to run again.

alter table linked_accounts add column if not exists fund text;
create index if not exists linked_accounts_by_org_fund on linked_accounts (org, fund);
