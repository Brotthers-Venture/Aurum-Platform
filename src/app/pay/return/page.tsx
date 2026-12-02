import type { Metadata } from "next";
import { Suspense } from "react";
import { PayReturn } from "@/components/billing/PayReturn";

export const metadata: Metadata = { title: "Payment" };

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <PayReturn />
    </Suspense>
  );
}
