"use client";

import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * The fund register on the shared database: funds (vehicles) linked to their GP organisation, investors, closes and
 * commitments. Money is kept in cents in the database and shown in whole currency units on screen. What a person can
 * read and change is decided by the database (see supabase/migrations/20261202060000_fund_register.sql); every
 * change is written to the audit log there.
 */

export type FundStatus = "Fundraising" | "Investing" | "Harvesting" | "Fully called" | "Liquidated";
export const FUND_STATUSES: FundStatus[] = ["Fundraising", "Investing", "Harvesting", "Fully called", "Liquidated"];
export const LEGAL_FORMS = ["Limited partnership", "Exempted limited partnership", "LLC", "FIP (Brazil)", "Corporation", "SPV"] as const;
export const INVESTOR_TYPES = [
  "Individual",
  "Joint",
  "Trust",
  "Corporation",
  "LLC",
  "Pension plan",
  "Endowment",
  "Foundation",
  "Insurance company",
  "Fund of funds",
  "Family office",
] as const;
export const TAX_FORMS = ["W-9", "W-8BEN", "W-8BEN-E", "W-8IMY"] as const;
export const KYC = ["Pending", "Under review", "Clear", "Expiring"] as const;

export type LiveFund = {
  id: string;
  name: string;
  short_name: string | null;
  legal_form: string;
  domicile: string;
  base_currency: "USD" | "BRL" | "EUR";
  vintage: number | null;
  strategy: string | null;
  status: FundStatus;
  target_size: number | null;
  gp_org: string | null;
  gp_name: string | null;
  manager_name: string | null;
  management_fee: string | null;
  hurdle_rate: number;
  carry_rate: number;
  term: string | null;
  auditor: string | null;
  bank: string | null;
  lei: string | null;
  first_close: string | null;
  final_close: string | null;
  created_at: string;
  organizations?: { name: string } | null;
};

export type LiveInvestor = {
  id: string;
  legal_name: string;
  investor_type: string;
  jurisdiction: string;
  tax_form: (typeof TAX_FORMS)[number];
  kyc_status: (typeof KYC)[number];
  relationship_manager: string | null;
  contact: string | null;
  email: string | null;
  address: string[] | null;
  created_at: string;
};

export type LiveClose = { id: string; fund_id: string; close_date: string; sequence: number; status: "Scheduled" | "Posted" };
export type LiveCommitment = {
  id: string;
  fund_id: string;
  investor_id: string;
  close_id: string;
  amount_cents: number;
  created_at: string;
  investors?: LiveInvestor | null;
  funds?: Pick<LiveFund, "id" | "name" | "short_name" | "base_currency"> | null;
};

const db = () => {
  const sb = supabaseBrowser();
  if (!sb) throw new Error("No database connected.");
  return sb;
};
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(friendly(e.message));
};
/** Database messages in plain words. */
function friendly(m: string) {
  if (/row-level security|permission denied/i.test(m)) return "You don't have access to change the fund register.";
  if (/duplicate key.*commitments_fund_id_investor_id/i.test(m)) return "This investor already has a commitment in this fund. Change its amount instead.";
  if (/duplicate key/i.test(m)) return "That already exists.";
  return m;
}

export const toCents = (v: number) => Math.round(v * 100);
export const fromCents = (c: number) => Number(c) / 100;

export function slugify(s: string) {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "item"
  );
}

/** A readable id that isn't taken yet: the name, then -2, -3… */
async function freeId(table: "funds" | "investors", base: string) {
  const { data } = await db().from(table).select("id").like("id", `${base}%`);
  const taken = new Set((data ?? []).map((r) => r.id as string));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/* ───────── funds ───────── */

export async function listFunds(gpOrg?: string): Promise<LiveFund[]> {
  let q = db().from("funds").select("*, organizations(name)").order("name");
  if (gpOrg) q = q.eq("gp_org", gpOrg);
  const { data, error } = await q;
  fail(error);
  return (data ?? []) as LiveFund[];
}

export async function getFund(id: string): Promise<LiveFund | null> {
  const { data, error } = await db().from("funds").select("*, organizations(name)").eq("id", id).maybeSingle();
  fail(error);
  return data as LiveFund | null;
}

export type FundInput = Omit<LiveFund, "id" | "created_at" | "organizations" | "gp_name" | "first_close" | "final_close">;

export async function createFund(input: FundInput, gpName: string) {
  const id = await freeId("funds", slugify(input.short_name || input.name));
  const { data: u } = await db().auth.getUser();
  const { error } = await db()
    .from("funds")
    .insert({ ...input, id, gp_name: gpName, created_by: u.user?.id });
  fail(error);
  return id;
}

export async function updateFund(id: string, patch: Partial<Omit<LiveFund, "id" | "created_at" | "organizations">>) {
  const { error } = await db().from("funds").update(patch).eq("id", id);
  fail(error);
}

/* ───────── investors ───────── */

export async function listInvestors(): Promise<LiveInvestor[]> {
  const { data, error } = await db().from("investors").select("*").order("legal_name");
  fail(error);
  return (data ?? []) as LiveInvestor[];
}

export type InvestorInput = Omit<LiveInvestor, "id" | "created_at">;

export async function createInvestor(input: InvestorInput) {
  const id = await freeId("investors", `inv-${slugify(input.legal_name)}`);
  const { data: u } = await db().auth.getUser();
  const { error } = await db()
    .from("investors")
    .insert({ ...input, id, created_by: u.user?.id });
  fail(error);
  return id;
}

export async function updateInvestor(id: string, patch: Partial<InvestorInput>) {
  const { error } = await db().from("investors").update(patch).eq("id", id);
  fail(error);
}

/* ───────── closes and commitments ───────── */

export async function listCloses(fundId: string): Promise<LiveClose[]> {
  const { data, error } = await db().from("fund_closes").select("*").eq("fund_id", fundId).order("sequence");
  fail(error);
  return (data ?? []) as LiveClose[];
}

/** Schedules the fund's next close. The first and last close dates on the fund follow its closes. */
export async function addClose(fundId: string, closeDate: string) {
  const closes = await listCloses(fundId);
  const { data, error } = await db()
    .from("fund_closes")
    .insert({ fund_id: fundId, close_date: closeDate, sequence: closes.length + 1 })
    .select("id")
    .single();
  fail(error);
  const dates = [...closes.map((c) => c.close_date), closeDate].sort();
  await updateFund(fundId, { first_close: dates[0] });
  return data!.id as string;
}

export async function listCommitments(filter: { fund?: string; investor?: string } = {}): Promise<LiveCommitment[]> {
  let q = db().from("commitments").select("*, investors(*), funds(id, name, short_name, base_currency)").order("created_at");
  if (filter.fund) q = q.eq("fund_id", filter.fund);
  if (filter.investor) q = q.eq("investor_id", filter.investor);
  const { data, error } = await q;
  fail(error);
  return (data ?? []) as LiveCommitment[];
}

export async function addCommitment(fundId: string, investorId: string, closeId: string, amount: number) {
  if (!(amount > 0)) throw new Error("Enter the amount committed.");
  const { data: u } = await db().auth.getUser();
  const { error } = await db()
    .from("commitments")
    .insert({ fund_id: fundId, investor_id: investorId, close_id: closeId, amount_cents: toCents(amount), created_by: u.user?.id });
  fail(error);
}

export async function setCommitment(id: string, amount: number) {
  if (!(amount > 0)) throw new Error("Enter the amount committed.");
  const { error } = await db()
    .from("commitments")
    .update({ amount_cents: toCents(amount) })
    .eq("id", id);
  fail(error);
}
