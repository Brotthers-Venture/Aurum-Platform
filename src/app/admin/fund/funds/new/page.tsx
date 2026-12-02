import type { Metadata } from "next";
import { Suspense } from "react";
import { NewVehicleForm } from "@/components/fund/NewVehicleForm";
import { LiveOrSample } from "@/components/orgs/Orgs";
import { NewFund } from "@/components/fund/LiveRegister";

export const metadata: Metadata = { title: "New fund" };

export default function NewVehiclePage() {
  return (
    <Suspense>
      <LiveOrSample live={<NewFund />}>
        <NewVehicleForm />
      </LiveOrSample>
    </Suspense>
  );
}
