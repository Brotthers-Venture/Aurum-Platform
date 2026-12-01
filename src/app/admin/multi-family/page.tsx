import type { Metadata } from "next";
import { ModulePage } from "@/components/firm/ModulePage";
import { MultiFamilyWorkspace } from "@/components/mfo/MultiFamilyWorkspace";
import { LiveOrSample } from "@/components/orgs/Orgs";
import { FamiliesDesk } from "@/components/orgs/People";

export const metadata: Metadata = { title: "Multi-Family Office" };

export default function Page() {
  return (
    <ModulePage context="Multi-Family Office">
      <LiveOrSample live={<FamiliesDesk />}>
        <MultiFamilyWorkspace />
      </LiveOrSample>
    </ModulePage>
  );
}
