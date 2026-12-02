import { actor, BankError, fail, stripe } from "@/lib/bank-server";

/**
 * POST /api/bank/disconnect  { accountId: string }
 * Ends the platform's access to the account at Stripe. The copy of past balances and transactions is kept, marked disconnected.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { accountId?: string };
    if (!body.accountId) throw new BankError("Missing account.");
    const { data: row } = await (await actor()).sb.from("linked_accounts").select("org").eq("id", body.accountId).maybeSingle();
    if (!row) throw new BankError("Account not found.", 404);
    const { sb, org, user } = await actor(row.org as string);
    await stripe("POST", `/financial_connections/accounts/${body.accountId}/disconnect`);
    await sb.from("linked_accounts").update({ status: "disconnected" }).eq("id", body.accountId);
    await sb.from("audit_log").insert({ user_id: user.id, action: "Disconnected a bank account", object_type: "organization", object_id: org });
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
