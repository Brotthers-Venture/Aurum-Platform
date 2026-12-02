import { accountRow, actor, BankError, fail, stripe, txnRow, type StripeAccount, type StripeTxn } from "@/lib/bank-server";

/**
 * POST /api/bank/refresh  { accountId: string }
 * Asks the bank for the latest balance (charged per call in live mode, so only on request) and brings in the
 * transactions Stripe has received since.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { accountId?: string };
    if (!body.accountId) throw new BankError("Missing account.");
    const { data: row } = await (await actor()).sb.from("linked_accounts").select("org").eq("id", body.accountId).maybeSingle();
    if (!row) throw new BankError("Account not found.", 404);
    const { sb, org } = await actor(row.org as string);
    await stripe("POST", `/financial_connections/accounts/${body.accountId}/refresh`, [["features[]", "balance"]]).catch(() => null);
    // The refresh finishes within seconds in most cases; read what Stripe has now.
    await new Promise((r) => setTimeout(r, 1500));
    const a = await stripe<StripeAccount>("GET", `/financial_connections/accounts/${body.accountId}`);
    await sb.from("linked_accounts").update(accountRow(a, org)).eq("id", a.id);
    const t = await stripe<{ data: StripeTxn[] }>("GET", "/financial_connections/transactions", [
      ["account", body.accountId],
      ["limit", "100"],
    ]);
    if (t.data.length) await sb.from("linked_transactions").upsert(t.data.map((x) => txnRow(x, org)));
    await sb.from("linked_accounts").update({ transactions_at: new Date().toISOString() }).eq("id", a.id);
    return Response.json({ ok: true, transactions: t.data.length });
  } catch (e) {
    return fail(e);
  }
}
