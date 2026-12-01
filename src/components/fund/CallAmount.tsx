"use client";

import { usePricedCalls } from "@/lib/economics";
import { money } from "@/lib/format";
import type { Currency } from "@/lib/data";

/** A capital call's total after the fund's share class discounts, for tables rendered on the server. */
export function CallAmount({ id, fallback, currency }: { id: string; fallback: number; currency: Currency }) {
  const priced = usePricedCalls();
  return <>{money(priced.get(id)?.amount ?? fallback, currency)}</>;
}
