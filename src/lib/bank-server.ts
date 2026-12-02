import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Server side of bank connections (Stripe Financial Connections). The Stripe secret key is read here only and never
 * reaches a browser. Every request acts as the signed-in person, so the database's own rules decide which family's
 * accounts they may touch.
 */

const STRIPE = "https://api.stripe.com/v1";

export class BankError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** A call to Stripe's API with a form-encoded body. */
export async function stripe<T = Record<string, unknown>>(method: "GET" | "POST", path: string, params: [string, string][] = []): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new BankError("Bank connections aren't set up yet: the Stripe key is missing.", 503);
  const body = new URLSearchParams(params).toString();
  const url = method === "GET" && body ? `${STRIPE}${path}?${body}` : `${STRIPE}${path}`;
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" },
    body: method === "POST" ? body : undefined,
    cache: "no-store",
  });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) throw new BankError(json.error?.message ?? `Stripe answered ${res.status}`, 502);
  return json;
}

/** The signed-in person and the organisation they act for; refuses an organisation they can't see. */
export async function actor(orgFromBody?: string) {
  const sb = await supabaseServer();
  if (!sb) throw new BankError("No database connected.", 503);
  const { data: u } = await sb.auth.getUser();
  if (!u.user) throw new BankError("Sign in first.", 401);
  const { data: p } = await sb.from("profiles").select("org, party, full_name").eq("user_id", u.user.id).maybeSingle();
  if (!p) throw new BankError("Your account has no access set up yet.", 403);
  const org = (orgFromBody || p.org) as string | null;
  if (!org) throw new BankError("Choose which family the account belongs to.", 400);
  const { data: ok } = await sb.rpc("can_see_org", { p_org: org });
  if (!ok) throw new BankError("You can't connect accounts for this organisation.", 403);
  return { sb, user: u.user, org };
}

type Money = Record<string, number>;
export type StripeAccount = {
  id: string;
  institution_name: string;
  display_name: string | null;
  last4: string | null;
  category: string;
  subcategory: string;
  status: string;
  balance: { as_of: number; current: Money; cash?: { available: Money | null }; credit?: { used: Money | null } } | null;
};
export type StripeTxn = { id: string; account: string; amount: number; currency: string; description: string; status: string; transacted_at: number };

const major = (m: Money | null | undefined) => {
  if (!m) return { amount: null as number | null, currency: "usd" };
  const [currency, cents] = Object.entries(m)[0] ?? ["usd", null];
  return { amount: cents === null || cents === undefined ? null : cents / 100, currency };
};

/** The platform's copy of an account, from Stripe's. */
export function accountRow(a: StripeAccount, org: string) {
  const cur = major(a.balance?.current);
  const avail = major(a.balance?.cash?.available ?? null);
  return {
    id: a.id,
    org,
    institution: a.institution_name ?? "",
    display_name: a.display_name ?? "",
    last4: a.last4 ?? "",
    category: a.category ?? "",
    subcategory: a.subcategory ?? "",
    status: a.status ?? "active",
    currency: cur.currency,
    current_balance: cur.amount,
    available_balance: avail.amount,
    balance_at: a.balance ? new Date(a.balance.as_of * 1000).toISOString() : null,
  };
}

export function txnRow(t: StripeTxn, org: string) {
  return {
    id: t.id,
    account_id: t.account,
    org,
    amount: t.amount / 100,
    currency: t.currency,
    description: t.description ?? "",
    status: t.status,
    transacted_at: new Date(t.transacted_at * 1000).toISOString(),
  };
}

/** Errors as JSON the screen can show. */
export function fail(e: unknown) {
  const status = e instanceof BankError ? e.status : 500;
  const message = e instanceof Error ? e.message : "Something went wrong";
  return Response.json({ error: message }, { status });
}
