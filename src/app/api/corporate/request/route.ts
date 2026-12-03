import { after } from "next/server";
import { AURUM } from "@/lib/brand";
import { sendMail, teamInbox, usd } from "@/lib/email-server";
import { BankError, fail, stripe } from "@/lib/bank-server";
import { adminDb, lineItems, origin, type CheckoutSession } from "@/lib/billing-server";
import { jurisdictionOf, quote, typeOf, type Draft } from "@/lib/formation";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * POST /api/corporate/request  { draft: Draft }
 * A company formation request from the public form (or a signed-in client). Saves the request for the Corporate team
 * and, when the client chose card, opens Stripe's payment page for the quote. The quote is recalculated here from the
 * jurisdiction, entity type and services, never taken from the browser.
 */
export async function POST(req: Request) {
  try {
    const { draft: d } = (await req.json()) as { draft?: Draft };
    if (!d || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email ?? "") || !d.name?.trim()) throw new BankError("The request is incomplete.");
    const j = jurisdictionOf(d);
    const t = typeOf(d);
    if (!j || !t) throw new BankError("Choose a jurisdiction and an entity type.");
    const q = quote(d);
    const db = adminDb();
    // A signed-in client's request is filed under their organisation.
    const sb = await supabaseServer();
    const { data: u } = sb ? await sb.auth.getUser() : { data: { user: null } };
    const { data: prof } = u.user && sb ? await sb.from("profiles").select("org, party").eq("user_id", u.user.id).maybeSingle() : { data: null };
    const org = prof?.party === "client" ? (prof.org as string) : null;
    const now = new Date();
    const ref = `AF-${now.toISOString().slice(2, 4)}${now.toISOString().slice(5, 7)}-${String(Math.floor(1000 + Math.random() * 9000))}`;
    const company = `${d.name.trim()} ${d.suffix}`;
    const { error } = await db.from("formation_requests").insert({
      ref,
      company,
      jurisdiction: j.name,
      entity_type: t.short,
      email: d.email,
      client_name: d.people.find((p) => p.owner)?.name ?? "",
      total: q.today,
      pay_method: d.pay === "card" ? "card" : "wire",
      draft: d,
      org,
    });
    if (error) throw new Error(error.message);
    const facts: [string, string][] = [
      ["Reference", ref],
      ["Company", company],
      ["Entity", `${t.short}, ${j.name}`],
      ["Total due today", usd(q.today)],
    ];
    // The applicant's confirmation and the team's notice go out after the reply, so the form isn't kept waiting.
    const confirm = (payUrl?: string) =>
      after(async () => {
        await sendMail({
          kind: "formation_received",
          to: d.email,
          subject: `We've received your request to form ${company} (${ref})`,
          body: [
            "Thank you. We have your request and our formation team will review it.",
            payUrl
              ? "If you haven't finished paying, you can use the secure payment link below. Nothing is filed until payment is received and an officer has reviewed your application."
              : `To pay by bank transfer, our bank details will reach you in a separate email from formation@${AURUM.domain}, quoting reference ${ref}. Please confirm the details with us by phone before sending any money: we never change bank details by email.`,
            "We'll be in touch if anything else is needed.",
          ],
          facts,
          action: payUrl ? { label: "Complete payment", url: payUrl } : undefined,
          org,
          object: { type: "formation", id: ref },
        });
        const team = teamInbox();
        if (team)
          await sendMail({
            kind: "team_formation_received",
            to: team,
            subject: `New formation request ${ref}: ${company}`,
            body: [`From ${d.email}. Paying by ${d.pay === "card" ? "card" : "bank transfer"}.`],
            facts,
            action: { label: "Open in Treasury", url: `${origin(req)}/admin/treasury?tab=formations` },
            object: { type: "formation", id: ref },
          });
      });
    if (d.pay !== "card") {
      confirm();
      return Response.json({ ref, total: q.today });
    }
    const session = await stripe<CheckoutSession>("POST", "/checkout/sessions", [
      ["mode", "payment"],
      ["customer_email", d.email],
      ["success_url", `${origin(req)}/pay/return?session_id={CHECKOUT_SESSION_ID}`],
      ["cancel_url", `${origin(req)}/pay/return?canceled=1&ref=${ref}`],
      ["metadata[formation]", ref],
      ["payment_intent_data[description]", `Company formation ${ref} — ${company}`],
      ...lineItems(q.lines.map((l) => ({ name: l.note ? `${l.label} (${l.note})` : l.label, amount: l.amount }))),
    ]);
    const { data: pay } = await db
      .from("payments")
      .insert({
        org,
        solution: "corporate",
        description: `Company formation — ${company}`,
        amount: q.today,
        mode: "payment",
        email: d.email,
        reference: { formation: ref },
        stripe_session: session.id,
        created_by: u.user?.id ?? null,
      })
      .select("id")
      .single();
    if (pay) await db.from("formation_requests").update({ payment_id: pay.id }).eq("ref", ref);
    confirm(session.url);
    return Response.json({ ref, total: q.today, url: session.url });
  } catch (e) {
    return fail(e);
  }
}
