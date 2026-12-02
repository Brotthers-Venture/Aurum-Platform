import { BankError, fail, stripe } from "@/lib/bank-server";
import { adminDb, type CheckoutSession } from "@/lib/billing-server";

/**
 * GET /api/billing/confirm?session_id=…
 * After Stripe's payment page: asks Stripe whether the payment went through and records it. Safe to call more than once.
 */
export async function GET(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("session_id");
    if (!id || !id.startsWith("cs_")) throw new BankError("Missing payment reference.");
    const db = adminDb();
    const { data: p } = await db.from("payments").select("*").eq("stripe_session", id).maybeSingle();
    if (!p) throw new BankError("This payment wasn't started from the platform.", 404);
    const s = await stripe<CheckoutSession>("GET", `/checkout/sessions/${id}`);
    const paid = s.status === "complete" && (s.payment_status === "paid" || (s.mode === "subscription" && !!s.subscription));
    // Bank (ACH) payments complete the page but settle days later: still pending until Stripe confirms.
    const status = paid ? "paid" : s.status === "expired" ? "canceled" : "pending";
    if (p.status !== status) {
      await db
        .from("payments")
        .update({ status, stripe_subscription: s.subscription, stripe_customer: s.customer ?? p.stripe_customer, paid_at: paid ? new Date().toISOString() : null })
        .eq("id", p.id);
      if (paid)
        await db
          .from("audit_log")
          .insert({ user_id: p.created_by, action: `Payment received: ${p.description}`, object_type: "payment", object_id: p.id, detail: { amount: p.amount, org: p.org } });
    }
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
