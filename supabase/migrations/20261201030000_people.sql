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
