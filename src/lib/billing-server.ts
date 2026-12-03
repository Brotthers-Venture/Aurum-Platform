import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/supabase/config";
import { BankError, stripe } from "@/lib/bank-server";

/**
 * Billing on the server. Payment records are written with the server-only secret key, after checking with Stripe,
 * so a browser can never mark a payment as paid. Neither secret ever reaches a browser.
 */

export function adminDb() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key || !SUPABASE_URL) throw new BankError("Payments aren't set up yet: the database's secret key is missing in Vercel.", 503);
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type Service = {
  id: string;
  solution: string;
  name: string;
  description: string;
  amount: number;
  currency: string;
  interval: "month" | "quarter" | "year" | null;
  active: boolean;
};

/** The Stripe customer for an organisation (shared with its bank connections). */
export async function customerFor(org: string, email?: string) {
  const db = adminDb();
  const { data } = await db.from("bank_holders").select("stripe_customer").eq("org", org).maybeSingle();
  if (data) return data.stripe_customer as string;
  const c = await stripe<{ id: string }>("POST", "/customers", [
    ["description", `Client ${org}`],
    ["metadata[org]", org],
    ...(email ? ([["email", email]] as [string, string][]) : []),
  ]);
  await db.from("bank_holders").insert({ org, stripe_customer: c.id });
  return c.id;
}

const cents = (n: number) => String(Math.round(n * 100));

/** Line items for Stripe Checkout, price given inline (no product setup needed in Stripe). */
export function lineItems(lines: { name: string; amount: number; currency?: string; interval?: Service["interval"] }[]): [string, string][] {
  return lines.flatMap((l, i) => {
    const p = `line_items[${i}]`;
    const out: [string, string][] = [
      [`${p}[quantity]`, "1"],
      [`${p}[price_data][currency]`, l.currency ?? "usd"],
      [`${p}[price_data][unit_amount]`, cents(l.amount)],
      [`${p}[price_data][product_data][name]`, l.name],
    ];
    if (l.interval) {
      out.push([`${p}[price_data][recurring][interval]`, l.interval === "quarter" ? "month" : l.interval]);
      if (l.interval === "quarter") out.push([`${p}[price_data][recurring][interval_count]`, "3"]);
    }
    return out;
  });
}

export const origin = (req: Request) => {
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
};

export type CheckoutSession = {
  id: string;
  url: string;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid" | "no_payment_required";
  mode: "payment" | "subscription";
  customer: string | null;
  subscription: string | null;
  payment_intent?: string | null;
  customer_details?: { email?: string | null } | null;
};

type Db = ReturnType<typeof adminDb>;
export type PaymentRow = {
  id: string;
  org: string | null;
  service_id: string | null;
  solution: string;
  description: string;
  amount: number;
  currency: string;
  mode: string;
  status: string;
  created_by: string | null;
};

/**
 * Records what Stripe says about a Checkout session on its payment row: paid, still pending (a bank debit settles in
 * a few days), not completed or failed. Used by the return page and by Stripe's notifications; safe to repeat.
 */
export async function settleSession(db: Db, s: CheckoutSession, failed = false): Promise<{ row: PaymentRow | null; status: string }> {
  const { data } = await db.from("payments").select("*").eq("stripe_session", s.id).maybeSingle();
  const row = data as PaymentRow | null;
  const paid = s.status === "complete" && (s.payment_status === "paid" || (s.mode === "subscription" && !!s.subscription && s.payment_status !== "unpaid"));
  const status = failed ? "failed" : paid ? "paid" : s.status === "expired" ? "canceled" : "pending";
  if (!row) return { row, status };
  if (row.status !== status && row.status !== "refunded") {
    await db
      .from("payments")
      .update({
        status,
        stripe_subscription: s.subscription,
        stripe_customer: s.customer ?? undefined,
        stripe_payment_intent: s.payment_intent ?? undefined,
        subscription_status: s.mode === "subscription" && paid ? "active" : undefined,
        paid_at: paid ? new Date().toISOString() : null,
      })
      .eq("id", row.id);
    if (paid) {
      await audit(db, row.created_by, `Payment received: ${row.description}`, row.id, { amount: row.amount, org: row.org });
      await paidEmail(row, s);
    }
    if (failed) await audit(db, row.created_by, `Payment failed: ${row.description}`, row.id, { amount: row.amount, org: row.org });
  }
  return { row, status };
}

/** Tells the payer (and the firm's team, if an inbox is set) that a payment arrived. */
async function paidEmail(row: PaymentRow & { email?: string | null }, s: CheckoutSession) {
  const { sendMail, orgEmail, teamInbox, usd } = await import("@/lib/email-server");
  const contact = await orgEmail(row.org);
  const to = row.email || s.customer_details?.email || contact.email;
  const facts: [string, string][] = [
    ["For", row.description],
    ["Amount", `${usd(row.amount, row.currency)}${s.mode === "subscription" ? " (renews automatically)" : ""}`],
    ["Date", new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })],
  ];
  if (to)
    await sendMail({
      kind: "payment_received",
      to,
      subject: `Payment received: ${row.description}`,
      body: [
        contact.name ? `Dear ${contact.name},` : "Hello,",
        s.mode === "subscription"
          ? "Thank you. Your payment has been received and your subscription is active. The same payment method is charged automatically at each renewal."
          : "Thank you. Your payment has been received. Please keep this email as your confirmation.",
      ],
      facts,
      org: row.org,
      object: { type: "payment", id: row.id },
    });
  const team = teamInbox();
  if (team)
    await sendMail({
      kind: "team_payment_received",
      to: team,
      subject: `Paid: ${row.description} (${usd(row.amount, row.currency)})`,
      body: [`${contact.name ?? to ?? "A client"} has paid.`],
      facts,
      org: row.org,
      object: { type: "payment", id: row.id },
    });
}

export async function audit(db: Db, user: string | null, action: string, id: string, detail: Record<string, unknown>) {
  await db.from("audit_log").insert({ user_id: user, action, object_type: "payment", object_id: id, detail });
}
