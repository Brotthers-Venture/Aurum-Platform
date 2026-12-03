"use client";

import { useEffect, useState } from "react";
import { Card, ModuleHeader, Pill } from "@/components/firm/kit";
import { SUPABASE_URL, supabaseConfigured } from "@/lib/supabase/config";
import { supabaseBrowser } from "@/lib/supabase/client";
import { EmailStatus } from "@/components/admin/EmailStatus";

type Status = { state: "checking" } | { state: "ok"; tables: number; policies: number; setup: string; compliance_desk?: boolean } | { state: "error"; message: string };

/** Whether the platform is connected to its database, and whether the setup script has been run. */
export function DatabaseStatus() {
  const [status, setStatus] = useState<Status>({ state: "checking" });
  const [who, setWho] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    sb.rpc("platform_status").then(({ data, error }) => {
      if (error)
        setStatus({
          state: "error",
          message: /platform_status/.test(error.message)
            ? "Connected, but the setup script hasn't been run yet."
            : /fetch/i.test(error.message)
              ? "Can't reach the database at this address. Check the project URL in the hosting settings."
              : error.message,
        });
      else setStatus({ state: "ok", ...(data as { tables: number; policies: number; setup: string; compliance_desk?: boolean }) });
    });
    sb.auth.getUser().then(({ data }) => setWho(data.user?.email ?? null));
  }, []);

  const host = SUPABASE_URL ? new URL(SUPABASE_URL).host : null;
  const rows: { label: string; value: React.ReactNode; tone?: "good" | "warn" | "bad" | "neutral"; pill?: string }[] = [
    {
      label: "Connection settings",
      value: supabaseConfigured ? host : "Not set in Vercel",
      pill: supabaseConfigured ? "Set" : "Missing",
      tone: supabaseConfigured ? "good" : "warn",
    },
    {
      label: "Database",
      value: !supabaseConfigured
        ? "—"
        : status.state === "checking"
          ? "Checking…"
          : status.state === "ok"
            ? `${status.tables} tables, ${status.policies} access policies`
            : status.message,
      pill: !supabaseConfigured ? "Waiting" : status.state === "ok" ? "Ready" : status.state === "checking" ? "Checking" : "Not ready",
      tone: !supabaseConfigured ? "neutral" : status.state === "ok" ? "good" : status.state === "checking" ? "neutral" : "bad",
    },
    { label: "Schema version", value: status.state === "ok" ? status.setup : "—" },
    {
      label: "Compliance desk",
      value:
        status.state !== "ok"
          ? "—"
          : status.compliance_desk
            ? "Approvals, records, calendar and holds are shared"
            : "Run the 1 December update (compliance desk) in the SQL Editor",
      pill: status.state !== "ok" ? undefined : status.compliance_desk ? "Ready" : "Not run",
      tone: status.state !== "ok" ? undefined : status.compliance_desk ? "good" : "warn",
    },
    { label: "Signed in as", value: !supabaseConfigured ? "Preview (no real sign-in)" : (who ?? "Not signed in") },
  ];

  return (
    <div className="mx-auto max-w-[880px] px-6 py-8 md:px-10">
      <ModuleHeader title="Database" />
      <p className="mt-2 max-w-[640px] text-[13.5px] leading-relaxed text-stone-500">
        {supabaseConfigured && status.state === "ok"
          ? "The platform is connected to its database. Screens move from sample data to stored records one at a time; until a screen moves, it still shows sample data."
          : supabaseConfigured
            ? "The connection settings are in place. The platform keeps showing sample data until the database below reports ready."
            : "The platform is running on sample data. It connects once the database address and public key are added to the hosting settings."}
      </p>
      <Card className="mt-6">
        <table className="w-full text-[13px]">
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-stone-200/70 last:border-0">
                <td className="w-[200px] px-5 py-3.5 text-stone-500">{r.label}</td>
                <td className="px-3 py-3.5 text-ink-900">{r.value}</td>
                <td className="px-5 py-3.5 text-right">{r.pill && <Pill tone={r.tone}>{r.pill}</Pill>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {status.state === "ok" && <EmailStatus />}
    </div>
  );
}
