import { createHmac, timingSafeEqual } from "node:crypto";
import { adminDb, audit, settleSession, type CheckoutSession, type PaymentRow } from "@/lib/billing-server";

/**
 * POST /api/stripe/webhook
 * Stripe's notifications about payments, so the platform's records follow what actually happens at Stripe without
 * anyone opening a page: payment pages completed or abandoned, bank debits that settle (or bounce) days later,
 * subscription renewals, failed charges, cancellations and refunds.
 *
 * Every notification is checked against the signing secret (STRIPE_WEBHOOK_SECRET, server-only) before anything is
 * read; an unsigned or altered request is refused. Each event is handled once, even when Stripe sends it again.
 */

type Event = { id: string; type: string; data: { object: Record<string, unknown> } };
type Invoice = {
  id: string;
  billing_reason: string | null;
  amount_paid: number;
  amount_due: number;
  currency: string;
  customer: string | null;
  subscription?: string | null;
  parent?: { subscription_details?: { subscription?: string | null } | null } | null;
  status_transitions?: { paid_at?: number | null };
};
type Subscription = { id: string; status: string };
type Charge = { payment_intent: string | null; amount: number; amount_refunded: number; refunded: boolean };

const TOLERANCE = 300; // seconds: a notification older than five minutes is refused (replay protection)

function verified(raw: string, header: string | null, secret: string) {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  return sigs.some((s) => {
    const got = Buffer.from(s);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "The webhook signing secret isn't set up yet." }, { status: 503 });
  const raw = await req.text();
  if (!verified(raw, req.headers.get("stripe-signature"), secret)) return Response.json({ error: "Signature check failed." }, { status: 400 });

  const event = JSON.parse(raw) as Event;
  const db = adminDb();
  // Once only: a repeat delivery finds its id already recorded and stops here.
  const { error: seen } = await db.from("stripe_events").insert({ id: event.id, type: event.type });
  if (seen) return Response.json({ received: true, repeat: seen.code === "23505" });

  try {
    await handle(db, event);
  } catch (e) {
    // Let Stripe retry later: forget the event so the retry is handled.
    await db.from("stripe_events").delete().eq("id", event.id);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
  return Response.json({ received: true });
}

async function handle(db: ReturnType<typeof adminDb>, event: Event) {
  const o = event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.expired":
      await settleSession(db, o as unknown as CheckoutSession);
      return;
    case "checkout.session.async_payment_failed":
      await settleSession(db, o as unknown as CheckoutSession, true);
      return;

    case "invoice.paid":
    case "invoice.payment_failed": {
      const inv = o as unknown as Invoice;
      // The first invoice of a subscription is the payment page itself, already recorded above.
      if (inv.billing_reason === "subscription_create") return;
      const sub = inv.subscription ?? inv.parent?.subscription_details?.subscription ?? null;
      if (!sub) return;
      const { data } = await db.from("payments").select("*").eq("stripe_subscription", sub).eq("mode", "subscription").maybeSingle();
      const start = data as PaymentRow | null;
      if (!start) return; // a subscription not started from the platform
      const paid = event.type === "invoice.paid";
      const { data: row } = await db
        .from("payments")
        .upsert(
          {
            org: start.org,
            service_id: start.service_id,
            solution: start.solution,
            description: start.description,
            amount: (paid ? inv.amount_paid : inv.amount_due) / 100,
            currency: inv.currency,
            mode: "renewal",
            status: paid ? "paid" : "failed",
            stripe_invoice: inv.id,
            stripe_subscription: sub,
            stripe_customer: inv.customer,
            reference: { renewal_of: start.id },
            paid_at: paid ? new Date((inv.status_transitions?.paid_at ?? Date.now() / 1000) * 1000).toISOString() : null,
          },
          { onConflict: "stripe_invoice" },
        )
        .select("id")
        .single();
      if (row) await audit(db, null, `${paid ? "Renewal paid" : "Renewal payment failed"}: ${start.description}`, row.id as string, { org: start.org, invoice: inv.id });
      return;
    }

    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = o as unknown as Subscription;
      const status = event.type === "customer.subscription.deleted" ? "canceled" : sub.status;
      const { data } = await db
        .from("payments")
        .update({ subscription_status: status })
        .eq("stripe_subscription", sub.id)
        .eq("mode", "subscription")
        .select("id, description, org");
      if (status === "canceled") for (const r of data ?? []) await audit(db, null, `Subscription ended: ${r.description}`, r.id as string, { org: r.org });
      return;
    }

    case "charge.refunded": {
      const ch = o as unknown as Charge;
      // A full refund marks the payment refunded; a partial one is noted in the audit log only.
      if (!ch.payment_intent) return;
      const { data } = await db.from("payments").select("id, description, org, created_by").eq("stripe_payment_intent", ch.payment_intent).maybeSingle();
      if (!data) return;
      if (ch.refunded || ch.amount_refunded >= ch.amount) await db.from("payments").update({ status: "refunded" }).eq("id", data.id);
      await audit(db, data.created_by as string | null, `Refund: ${data.description}`, data.id as string, { org: data.org, refunded: ch.amount_refunded / 100 });
      return;
    }
  }
}
