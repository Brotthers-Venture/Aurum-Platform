import type { Metadata } from "next";
import { NavOverview } from "@/components/fund/NavOverview";

export const metadata: Metadata = { title: "NAV administration" };

export default function Page() {
  return <NavOverview />;
}
