import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { LateNoticeBook, type LateKind } from "@/components/fund/LateNoticeBook";
import { capitalCalls } from "@/lib/data";

export const metadata: Metadata = { title: "Late payment notice" };

const KINDS: LateKind[] = ["final", "default"];

export function generateStaticParams() {
  return capitalCalls.filter((c) => c.status !== "Draft").flatMap((c) => KINDS.flatMap((kind) => c.allocations.map((a) => ({ callId: c.id, kind, investorId: a.investorId }))));
}

async function Book({ params }: { params: Promise<{ callId: string; kind: string; investorId: string }> }) {
  const { callId, kind, investorId } = await params;
  if (!KINDS.includes(kind as LateKind)) notFound();
  return <LateNoticeBook callId={callId} kind={kind as LateKind} investorId={investorId} />;
}

export default function Page({ params }: { params: Promise<{ callId: string; kind: string; investorId: string }> }) {
  return (
    <Suspense>
      <Book params={params} />
    </Suspense>
  );
}
