import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";
import { DatabaseStatus } from "@/components/admin/DatabaseStatus";

export const metadata: Metadata = { title: "Database" };

export default function DatabasePage() {
  return (
    <AppShell context="Database">
      <DatabaseStatus />
    </AppShell>
  );
}
