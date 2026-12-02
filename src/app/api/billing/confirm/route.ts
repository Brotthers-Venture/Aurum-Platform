import { BankError, fail, stripe } from "@/lib/bank-server";
import { adminDb, settleSession, type CheckoutSession } from "@/lib/billing-server";

/**
 * GET /api/billing/confirm?session_id=…
 * After Stripe's payment page: asks Stripe whether the payment went through and records it. Safe to call more than once.
 */
export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("session_id");
    if (!id || !id.startsWith("cs_")) throw new BankError("Missing payment reference.");
    const db = adminDb();
    const s = await stripe<CheckoutSession>("GET", `/checkout/sessions/${id}`);
    const { row: p, status } = await settleSession(db, s);
    if (!p) throw new BankError("This payment wasn't started from the platform.", 404);
    const { data: f } = await db.from("formation_requests").select("ref, company").eq("payment_id", p.id).maybeSingle();
    return Response.json({
      status,
      description: p.description,
      amount: p.amount,
      currency: p.currency,
      mode: p.mode,
      formation: f ?? null,
      completedPage: s.status === "complete",
    });
  } catch (e) {
    return fail(e);
  }
}
