import { notFound } from "next/navigation";
import { CapitalCallView } from "@/components/fund/CapitalCallView";
import { capitalCalls } from "@/lib/data";

export function generateStaticParams() {
  return capitalCalls.map((c) => ({ id: c.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = capitalCalls.find((x) => x.id === id);
  return { title: c ? `Capital Call No. ${c.number}` : "Capital call" };
}

export default async function CapitalCallDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!capitalCalls.some((c) => c.id === id)) notFound();
  return <CapitalCallView id={id} />;
}
