import { Suspense } from "react";
import { notFound } from "next/navigation";
import { gpById, gps } from "@/lib/gps";
import { fundsForGp } from "@/lib/gpData";
import { PageHead } from "@/components/gp/GpKit";
import { BankAccounts } from "@/components/bank/BankAccounts";

export function generateStaticParams() {
  return gps.map((g) => ({ gpId: g.id }));
}

export const metadata = { title: "Banking" };

export default function GpBankingPage({ params }: { params: Promise<{ gpId: string }> }) {
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <Body params={params} />
    </Suspense>
  );
}

/** The GP's funds' operating accounts, connected through Stripe. Needs the GP's people signed in to the database. */
async function Body({ params }: { params: Promise<{ gpId: string }> }) {
  const { gpId } = await params;
  const gp = gpById(gpId);
  if (!gp) notFound();
  return (
    <div className="mx-auto w-full max-w-[1100px] px-6 pb-10 pt-4">
      <PageHead eyebrow={gp.shortName} title="Banking" />
      <div className="mt-4 rounded-[12px] border border-stone-200 bg-white p-6">
        <BankAccounts org={gp.id} funds={fundsForGp(gp.id).map((f) => f.shortName)} compact />
      </div>
    </div>
  );
}
