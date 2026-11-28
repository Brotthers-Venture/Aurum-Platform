import type { Metadata } from "next";
import { Suspense } from "react";
import { NavOverview } from "@/components/fund/NavOverview";

export const metadata: Metadata = { title: "NAV administration" };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <NavOverview />
    </Suspense>
  );
}
