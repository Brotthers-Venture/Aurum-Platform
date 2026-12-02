-- The payment routes run on the server with the database's secret (service_role) key. This project grants no table
-- access by default, so the server key needs it spelled out, limited to the tables billing uses.
grant usage on schema public to service_role;
grant select, insert, update on public.billing_services, public.payments, public.formation_requests, public.bank_holders to service_role;
grant select, insert on public.audit_log to service_role;
