"use client";

import { useBrand } from "@/components/brand/BrandProvider";
import { withinUmbrella, type HexaId } from "@/lib/hexa";
import { solutions } from "@/lib/solutions";

/** The solutions the firm's umbrella runs: all of them for the platform's firm, Multi-Family Office for a family-office tenant. */
export function useSolutions() {
  const { brand } = useBrand();
  const ok = withinUmbrella("all", brand.kind);
  return ok === "all" ? solutions : solutions.filter((s) => ok.includes(s.id as HexaId));
}
