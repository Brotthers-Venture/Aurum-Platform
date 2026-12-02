import { accountRow, actor, BankError, fail, stripe, type StripeAccount } from "@/lib/bank-server";

/**
 * POST /api/bank/save  { sessionId: string, org?: string, fund?: string }
 * After the person finishes in Stripe's window: reads the session from Stripe (never trusting the browser's list),
 * checks it belongs to this family, keeps a copy of each account and starts the daily transaction feed.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { sessionId?: string; org?: string; fund?: string };
    if (!body.sessionId) throw new BankError("Missing session.");
    const { sb, org, user } = await actor(body.org);
    const { data: holder } = await sb.from("bank_holders").select("stripe_customer").eq("org", org).maybeSingle();
    const s = await stripe<{ account_holder: { customer?: string }; accounts: { data: StripeAccount[] } }>("GET", `/financial_connections/sessions/${body.sessionId}`);
    if (!holder || s.account_holder.customer !== holder.stripe_customer) throw new BankError("This connection doesn't belong to this family.", 403);
    // A fund's operating account carries the fund it serves.
    const fund = body.fund?.trim() || null;
    const rows = s.accounts.data.map((a) => ({ ...accountRow(a, org), ...(fund ? { fund } : {}) }));
    if (rows.length) {
      const { error } = await sb.from("linked_accounts").upsert(rows);
      if (error) throw new Error(error.message);
    }
    // Transactions arrive from the bank in the background once subscribed; Refresh brings them in.
    await Promise.all(rows.map((r) => stripe("POST", `/financial_connections/accounts/${r.id}/subscribe`, [["features[]", "transactions"]]).catch(() => null)));
    await sb
      .from("audit_log")
      .insert({ user_id: user.id, action: `Connected ${rows.length} bank account${rows.length === 1 ? "" : "s"}`, object_type: "organization", object_id: org });
    return Response.json({ saved: rows.length });
  } catch (e) {
    return fail(e);
  }
}
