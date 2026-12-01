/**
 * Class pricing for the ledger. Each applied economics version that defines share classes becomes one step on a
 * timeline: from its effective date, each partner's share of the management fee is charged at their class's
 * discount, and distributions run the waterfall class by class at each class's carry.
 *
 * Pure data, no browser state: the economics store builds the timeline and passes it in, so the same books come
 * out wherever they are built.
 */
export type PricedClass = { id: string; name: string; feeDiscount: number; carryRate: number };
export type ClassPricing = {
  /** the economics version this step comes from */
  version: number;
  effective: string;
  classes: PricedClass[];
  /** partner → class id; partners not listed are in the first (standard) class */
  classOf: Record<string, string>;
};
/** Ascending by effective date. Empty: one class, headline terms for everyone. */
export type PricingTimeline = ClassPricing[];

export function pricingAt(tl: PricingTimeline | undefined, date: string): ClassPricing | null {
  if (!tl?.length) return null;
  return [...tl].reverse().find((p) => p.effective <= date) ?? null;
}

export function classOfPartner(p: ClassPricing | null, investorId: string): PricedClass | null {
  if (!p) return null;
  return p.classes.find((c) => c.id === p.classOf[investorId]) ?? p.classes[0] ?? null;
}

export const discountOf = (p: ClassPricing | null, investorId: string) => classOfPartner(p, investorId)?.feeDiscount ?? 0;

/** A stable key for the engine's cache. */
export const pricingKey = (tl: PricingTimeline | undefined) =>
  tl?.length
    ? tl.map((p) => `${p.version}:${p.effective}:${p.classes.map((c) => `${c.id}/${c.feeDiscount}/${c.carryRate}`).join(",")}:${JSON.stringify(p.classOf)}`).join("|")
    : "";
