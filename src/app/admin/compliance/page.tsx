import type { Metadata } from "next";
import { Suspense } from "react";
import { ModulePage } from "@/components/firm/ModulePage";
import { ComplianceWorkspace, type ComplianceTab } from "@/components/firm/ComplianceWorkspace";

export const metadata: Metadata = { title: "Compliance" };

const tabs: ComplianceTab[] = ["approvals", "records", "communications", "calendar", "audit"];

export default function Page({ searchParams }: { searchParams: Promise<{ tab?: string; new?: string }> }) {
  return (
    <ModulePage context="Compliance">
      <Suspense fallback={<div className="min-h-[70vh]" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </ModulePage>
  );
}

async function Body({ searchParams }: { searchParams: Promise<{ tab?: string; new?: string }> }) {
  const { tab, new: add } = await searchParams;
  const t = tabs.includes(tab as ComplianceTab) ? (tab as ComplianceTab) : "approvals";
  return <ComplianceWorkspace key={`${t}${add ?? ""}`} tab={t} startNew={t === "calendar" && add === "1"} />;
}
