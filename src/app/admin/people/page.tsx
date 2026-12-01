import type { Metadata } from "next";
import { ModulePage } from "@/components/firm/ModulePage";
import { PeopleDesk } from "@/components/orgs/People";

export const metadata: Metadata = { title: "People" };

export default function Page() {
  return (
    <ModulePage context="People">
      <PeopleDesk />
    </ModulePage>
  );
}
