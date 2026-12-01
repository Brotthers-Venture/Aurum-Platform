import { Suspense, type ReactNode } from "react";
import { PreviewNotice } from "@/components/admin/PreviewNotice";
import { UmbrellaGate } from "@/components/admin/UmbrellaGate";
import { SampleNotice } from "@/components/admin/SampleNotice";

/** The preview person (who is looking) is provided at the root, so portals know it too. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* the gate reads the address; until it can, the page renders as it would without it */}
      <Suspense fallback={children}>
        <UmbrellaGate>{children}</UmbrellaGate>
        <SampleNotice />
      </Suspense>
      <PreviewNotice />
    </>
  );
}
