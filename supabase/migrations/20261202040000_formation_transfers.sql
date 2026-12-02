-- Company formations paid by bank transfer: Stripe never sees the money, so the firm records it. Only the platform
-- administrator and accounting staff can, once per request; it adds a paid entry to payments so Treasury's totals hold,
-- and writes the audit log. Nothing else about a payment can be changed from the browser.
create or replace function formation_transfer_received(p_ref text, p_amount numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  f formation_requests;
  pid uuid;
begin
  if coalesce(my_role()::text, '') not in ('staff_admin', 'staff_accounting') then
    raise exception 'Only the administrator or accounting can record a transfer';
  end if;
  select * into f from formation_requests where ref = p_ref for update;
  if not found then raise exception 'No formation request %', p_ref; end if;
  if f.pay_method <> 'wire' then raise exception 'This request is paid by card through Stripe'; end if;
  if f.payment_id is not null then raise exception 'A transfer is already recorded for %', p_ref; end if;
  if p_amount is not null and p_amount <= 0 then raise exception 'Enter the amount received'; end if;
  insert into payments (org, solution, description, amount, currency, mode, status, email, reference, created_by, paid_at)
  values (f.org, 'corporate', 'Company formation — ' || f.company, coalesce(p_amount, f.total), 'usd', 'payment', 'paid', f.email,
          jsonb_build_object('formation', f.ref, 'method', 'transfer'), auth.uid(), now())
  returning id into pid;
  update formation_requests set payment_id = pid, status = 'Paid' where ref = p_ref;
  insert into audit_log (user_id, action, object_type, object_id, detail)
  values (auth.uid(), 'Transfer recorded: ' || f.company, 'payment', pid::text, jsonb_build_object('formation', f.ref, 'amount', coalesce(p_amount, f.total)));
  return pid;
end $$;
revoke all on function formation_transfer_received(text, numeric) from public;
grant execute on function formation_transfer_received(text, numeric) to authenticated;
