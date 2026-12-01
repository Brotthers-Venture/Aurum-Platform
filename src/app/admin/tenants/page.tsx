import type { Metadata } from "next";
import { ModulePage } from "@/components/firm/ModulePage";
import { TenantsDesk } from "@/components/orgs/Orgs";

export const metadata: Metadata = { title: "Tenants" };

export default function Page() {
  return (
    <ModulePage context="Tenants">
      <TenantsDesk />
    </ModulePage>
  );
}
