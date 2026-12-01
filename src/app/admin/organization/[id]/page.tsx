import type { Metadata } from "next";
import { Suspense } from "react";
import { ModulePage } from "@/components/firm/ModulePage";
import { OrgProfile } from "@/components/orgs/Orgs";

export const metadata: Metadata = { title: "Organisation" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <ModulePage context="Organisation">
      <Suspense fallback={<div className="min-h-[40vh]" />}>
        <Body params={params} />
      </Suspense>
    </ModulePage>
  );
}

async function Body({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrgProfile id={id} />;
}
