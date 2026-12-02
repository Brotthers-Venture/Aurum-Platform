import { actor, fail, stripe } from "@/lib/bank-server";

/**
 * POST /api/bank/session  { org?: string }
 * Opens a Stripe Financial Connections session for a family. Returns the client secret Stripe's window needs.
 * The family's Stripe customer is created on first use and kept in bank_holders.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { org?: string };
    const { sb, org } = await actor(body.org);
    let { data: holder } = await sb.from("bank_holders").select("stripe_customer").eq("org", org).maybeSingle();
    if (!holder) {
      const c = await stripe<{ id: string }>("POST", "/customers", [
        ["description", `Bank connections for ${org}`],
        ["metadata[org]", org],
      ]);
      const { error } = await sb.from("bank_holders").insert({ org, stripe_customer: c.id });
      if (error) throw new Error(error.message);
      holder = { stripe_customer: c.id };
    }
    const s = await stripe<{ id: string; client_secret: string }>("POST", "/financial_connections/sessions", [
      ["account_holder[type]", "customer"],
      ["account_holder[customer]", holder.stripe_customer],
      ["permissions[]", "balances"],
      ["permissions[]", "transactions"],
      ["prefetch[]", "balances"],
      ["filters[countries][]", "US"],
    ]);
    return Response.json({ clientSecret: s.client_secret, sessionId: s.id, org });
  } catch (e) {
    return fail(e);
  }
}
