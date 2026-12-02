import { actor, BankError, fail, stripe } from "@/lib/bank-server";
import { adminDb, customerFor, lineItems, origin, type CheckoutSession, type Service } from "@/lib/billing-server";

/**
 * POST /api/billing/checkout  { serviceId: string, org?: string }
 * A family (or the firm, for a family) starts paying for a service: a subscription when the service repeats, a single
 * payment otherwise. Returns the Stripe payment page's address. The amount always comes from the price list, never the browser.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { serviceId?: string; org?: string };
    if (!body.serviceId) throw new BankError("Choose a service.");
    const { org, user } = await actor(body.org);
    const db = adminDb();
    const { data: s } = await db.from("billing_services").select("*").eq("id", body.serviceId).eq("active", true).maybeSingle();
    if (!s) throw new BankError("That service isn't on the price list.", 404);
    const service = s as Service;
    const customer = await customerFor(org, user.email ?? undefined);
    const mode = service.interval ? "subscription" : "payment";
    const session = await stripe<CheckoutSession>("POST", "/checkout/sessions", [
      ["mode", mode],
      ["customer", customer],
      ["success_url", `${origin(req)}/pay/return?session_id={CHECKOUT_SESSION_ID}`],
      ["cancel_url", `${origin(req)}/pay/return?canceled=1`],
      ["metadata[org]", org],
      ["metadata[service]", service.id],
      ...lineItems([{ name: service.name, amount: Number(service.amount), currency: service.currency, interval: service.interval }]),
    ]);
    await db.from("payments").insert({
      org,
      service_id: service.id,
      solution: service.solution,
      description: service.name,
      amount: service.amount,
      currency: service.currency,
      mode,
      stripe_session: session.id,
      stripe_customer: customer,
      created_by: user.id,
    });
    return Response.json({ url: session.url });
  } catch (e) {
    return fail(e);
  }
}
