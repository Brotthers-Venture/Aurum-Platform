"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useBrand } from "@/components/brand/BrandProvider";
import { hexaOf, withinUmbrella } from "@/lib/hexa";

/**
 * A solution the firm's umbrella doesn't run has no page on its platform, even by address: a family-office tenant
 * reaching /admin/fund sees why, and the way back.
 */
export function UmbrellaGate({ children }: { children: ReactNode }) {
  const { brand } = useBrand();
  const path = usePathname();
  const h = hexaOf(path ?? "");
  const allowed = !h || withinUmbrella("all", brand.kind) === "all" || (withinUmbrella("all", brand.kind) as string[]).includes(h.id);
  if (allowed) return <>{children}</>;
  return (
    <div className="ws flex min-h-screen items-center justify-center bg-d-bg p-8 text-center">
      <div className="max-w-[440px]">
        <h1 className="text-[20px] font-semibold text-d-text">
          {h!.name} isn&apos;t part of {brand.name}&apos;s platform
        </h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-d-text-2">
          {brand.name} runs the Multi-Family Office solution for its families, with its team rooms. Other solutions are run by the platform&apos;s own firm.
        </p>
        <Link href="/admin" className="mt-6 inline-block rounded-[8px] border border-d-line px-4 py-2 text-[13px] font-semibold text-d-text hover:bg-d-raise">
          Back to the console
        </Link>
      </div>
    </div>
  );
}
