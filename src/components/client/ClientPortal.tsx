"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Building2, Check, FileText, Users } from "lucide-react";
import { cx } from "@/components/ui";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { ScopedMessages } from "@/components/comms/ScopedMessages";
import { AURUM, PRESETS, brandVars, type Brand } from "@/lib/brand";
import { useBrand } from "@/components/brand/BrandProvider";
import { BankAccounts } from "@/components/bank/BankAccounts";
import { STAGES, jurisdictions, type Formation } from "@/lib/formation";
import { TENANTS, clientFormations, isOnboardedClient } from "@/lib/parties";
import { people as commsPeople } from "@/lib/comms";
import { familyOf, loadTodos } from "@/lib/wealth";
import type { WealthPageId } from "@/components/wealth/ui";
import { Membership } from "@/components/billing/LiveBilling";
import { FamilyShell, type PortalRoom } from "./FamilyShell";
import { progress } from "@/lib/checklist";
import { WealthPlatform } from "@/components/wealth/WealthPlatform";
import { OwnerWallet } from "@/components/blockchain/OwnerWallet";
import { ClientBanking } from "@/components/banking/ClientBanking";
import { ENTITIES } from "@/lib/banking/data";
import { TOKENS } from "@/lib/blockchain/data";
import { inConstruction } from "@/lib/solutions";
import { ClientChecklist, useChecklists } from "@/components/onboarding/Checklist";

const when = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const jName = (id: string) => jurisdictions.find((j) => j.id === id)?.name ?? id;

/** Family holding structures already administered (sample); companies formed through Corporate Solution join them. */
const FAMILY_ENTITIES: Record<string, { name: string; kind: string; where: string; role: string }[]> = {
  halvorsen: [
    { name: "Halvorsen Family Trust", kind: "Trust", where: "Delaware", role: "Top holding" },
    { name: "Halvorsen Holdings LLC", kind: "LLC", where: "Delaware", role: "Operating holding" },
    { name: "Halvorsen Real Estate LP", kind: "Limited partnership", where: "Florida", role: "Property portfolio" },
  ],
  valenca: [
    { name: "Valença Participações Ltda.", kind: "Sociedade limitada", where: "São Paulo", role: "Top holding" },
    { name: "Valença Offshore Ltd.", kind: "Company", where: "British Virgin Islands", role: "International assets" },
  ],
};
const DOCS = [
  "Certificate of formation",
  "Operating agreement",
  "EIN confirmation",
  "Registered agent appointment",
  "Beneficial ownership report",
  "Annual consolidated statement",
];

/**
 * The client's own portal. Before a company is formed it shows the Corporate Solution application in progress;
 * once formed, the client portal — the Multi-Family Office platform from the client's side. A tenant's clients
 * see the tenant's brand (B2B2C); Aurum's direct clients see Aurum's.
 */
export function ClientPortal() {
  const { member, signedIn } = usePreviewRole();
  const pageBrand = useBrand().brand;
  const [tab, setTab] = useState<"overview" | "documents" | "messages" | "wealth" | "onboarding" | "shares" | "banking" | "membership">("wealth");
  const [wealthPage, setWealthPage] = useState<WealthPageId>("overview");
  const lists = useChecklists() ?? [];
  if (member.party !== "client")
    return (
      <div className="flex min-h-dvh items-center justify-center bg-d-bg p-8 text-center">
        <div>
          <h1 className="text-[20px] font-semibold text-d-text">Client portal</h1>
          <p className="mt-2 max-w-[420px] text-[13px] text-d-text-2">
            Clients sign in here. To preview it, choose a client under “Preview as” in the account menu of the console.
          </p>
          <Link href="/admin" className="mt-4 inline-flex text-[13px] font-semibold text-d-text underline-offset-2 hover:underline">
            Back to the console
          </Link>
        </div>
      </div>
    );

  const tenant = member.tenantId ? TENANTS.find((t) => t.id === member.tenantId) : undefined;
  // A tenant created on the platform: its brand is already on the page (set at sign-in).
  const brand: Brand = tenant ? (PRESETS.find((p) => p.id === tenant.brandPreset) ?? AURUM) : member.tenantId && signedIn ? pageBrand : AURUM;
  const formed = isOnboardedClient(member.org);
  const forms = clientFormations(member.org);
  const team = commsPeople.filter((p) => p.org === member.org);
  const family = familyOf(member.org);
  const mine = lists.filter((l) => l.org === member.org);
  const openLists = mine.filter((l) => progress(l).open > 0);
  // Banking and Shares come from solutions only the platform's own firm runs; a family-office tenant's families don't get them
  const firmOnly = brand.kind !== "mfo";
  // Blockchain and Banking are in construction: no Shares or Banking tab for any client yet.
  const hasShares = !inConstruction("blockchain") && firmOnly && TOKENS.some((t) => t.clientOrg === member.org && t.status === "Live");
  // Signed in to the database, a family connects its real bank accounts (Stripe); the sample banking stays in construction.
  const liveBanking = !!signedIn && member.id === signedIn.id;
  const hasBanking = liveBanking || (!inConstruction("banking") && firmOnly && ENTITIES.some((e) => e.clientOrg === member.org));
  // A client of the platform's own firm (not a tenant's family) pays its membership through Stripe.
  const liveMembership = liveBanking && !member.tenantId;
  const view =
    tab === "membership" && !liveMembership
      ? "overview"
      : tab === "wealth" && !family
        ? "overview"
        : tab === "shares" && !hasShares
          ? "overview"
          : tab === "banking" && !hasBanking
            ? "overview"
            : tab;
  const entities = [
    ...(FAMILY_ENTITIES[member.org] ?? []),
    ...forms
      .filter((f) => f.stage === "Incorporated" || f.stage === "Post-formation")
      .map((f) => ({ name: f.company, kind: f.type, where: jName(f.jurisdiction), role: "Formed through Corporate Solution" })),
  ];

  const todosForMe = family ? loadTodos().filter((t) => t.family === family.id && !t.done && t.owner === member.name) : [];
  const openItems = openLists.reduce((n, l) => n + progress(l).open, 0);
  const rooms: PortalRoom[] = [
    ...(family
      ? [{ id: "wealth" as const, label: "Wealth" }]
      : [
          { id: "overview" as const, label: "Overview" },
          { id: "documents" as const, label: "Documents" },
        ]),
    ...(hasBanking ? [{ id: "banking" as const, label: "Banking" }] : []),
    ...(hasShares ? [{ id: "shares" as const, label: "Shares" }] : []),
    ...(liveMembership ? [{ id: "membership" as const, label: "Membership" }] : []),
    ...(mine.length ? [{ id: "onboarding" as const, label: "Onboarding", badge: openItems }] : []),
    { id: "messages" as const, label: "Messages" },
  ];
  const alerts = [
    ...todosForMe.map((t) => ({ id: t.id, text: t.text, go: () => (setTab("wealth"), setWealthPage("todos")) })),
    ...(openItems ? [{ id: "onb", text: `${openItems} onboarding ${openItems === 1 ? "item is" : "items are"} waiting for you`, go: () => setTab("onboarding") }] : []),
  ];

  if (!formed)
    return (
      <div style={brandVars(brand) as React.CSSProperties}>
        <div className="ws ws-bridge ws-portal min-h-dvh bg-d-bg">
          <FamilyShell
            brand={brand}
            tenant={!!tenant}
            person={member.name}
            org={member.orgName}
            rooms={[]}
            view="overview"
            onView={() => {}}
            wealthPage="overview"
            onWealthPage={() => {}}
            alerts={[]}
          >
            <FormationProgress
              forms={forms}
              name={member.name.split(" ")[0]}
              brandName={brand.name}
              checklists={mine.map((c) => (
                <ClientChecklist key={c.id} c={c} actor={member.name} />
              ))}
            />
          </FamilyShell>
        </div>
      </div>
    );

  return (
    <div style={brandVars(brand) as React.CSSProperties}>
      <div className="ws ws-bridge ws-portal min-h-dvh bg-d-bg">
        <FamilyShell
          brand={brand}
          tenant={!!tenant}
          person={member.name}
          org={member.orgName}
          family={family ?? undefined}
          rooms={rooms}
          view={view}
          onView={setTab}
          wealthPage={wealthPage}
          onWealthPage={setWealthPage}
          rm={family?.rm}
          alerts={alerts}
        >
          {view === "membership" ? (
            <div className="mx-auto max-w-[1120px]">
              <Membership org={member.org} />
            </div>
          ) : view === "banking" ? (
            <div className="mx-auto max-w-[1120px]">
              <h1 className="mb-5 text-[24px] font-semibold tracking-[-0.02em] text-d-text">Banking</h1>
              {liveBanking ? <BankAccounts compact /> : <ClientBanking org={member.org} person={member.name} />}
            </div>
          ) : view === "shares" ? (
            <div className="mx-auto max-w-[1120px]">
              <h1 className="mb-5 text-[24px] font-semibold tracking-[-0.02em] text-d-text">Shares</h1>
              <OwnerWallet org={member.org} person={member.name} />
            </div>
          ) : view === "wealth" && family ? (
            <WealthPlatform family={family} mode="client" actor={member.name} actorId={member.id} page={wealthPage} onPage={setWealthPage} showNav={false} />
          ) : view === "onboarding" ? (
            <div className="mx-auto max-w-[820px] space-y-10">
              {mine.map((c) => (
                <ClientChecklist key={c.id} c={c} actor={member.name} />
              ))}
            </div>
          ) : view === "overview" ? (
            <div className="space-y-8">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-d-text-3">{tenant ? `${brand.name} · client portal` : "Client portal"}</div>
                <h1 className="mt-2 font-serif text-[32px] leading-tight text-d-text">{member.orgName}</h1>
                <p className="mt-1 text-[14px] text-d-text-2">Your structure, documents and conversations in one place.</p>
              </div>
              <section>
                <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold text-d-text">
                  <Building2 size={15} /> Your structure
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {entities.map((e) => (
                    <div key={e.name} className="rounded-[10px] border border-d-line bg-d-surface p-4">
                      <div className="text-[11px] text-d-text-3">{e.role}</div>
                      <div className="mt-1 text-[14px] font-semibold text-d-text">{e.name}</div>
                      <div className="mt-0.5 text-[12px] text-d-text-2">
                        {e.kind} · {e.where}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              {forms.length > 0 && (
                <section>
                  <h2 className="mb-3 text-[14px] font-semibold text-d-text">Companies with {tenant ? brand.name : "us"}</h2>
                  <div className="overflow-hidden rounded-[10px] border border-d-line bg-d-surface">
                    {forms.map((f) => (
                      <div key={f.ref} className="flex items-center gap-4 border-b border-d-line-soft px-4 py-3 last:border-0 text-[13px]">
                        <span className="flex-1 font-medium text-d-text">{f.company}</span>
                        <span className="text-d-text-3">{jName(f.jurisdiction)}</span>
                        <span className="text-d-text-3">{f.ref}</span>
                        <span className="font-medium text-d-text">{f.stage}</span>
                      </div>
                    ))}
                  </div>
                  <Link href="/incorporate" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-d-text hover:underline">
                    Form another company <ArrowRight size={13} />
                  </Link>
                </section>
              )}
              <section>
                <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold text-d-text">
                  <Users size={15} /> Your team
                </h2>
                <div className="flex flex-wrap gap-2">
                  {team.map((p) => (
                    <span key={p.id} className="rounded-full border border-d-line bg-d-surface px-3 py-1.5 text-[12.5px] text-d-text">
                      {p.name} <span className="text-d-text-3">· {p.title}</span>
                    </span>
                  ))}
                </div>
              </section>
            </div>
          ) : view === "documents" ? (
            <div className="overflow-hidden rounded-[10px] border border-d-line bg-d-surface">
              {entities.flatMap((e, i) =>
                DOCS.slice(0, i === 0 ? 6 : 3).map((d) => (
                  <div key={e.name + d} className="flex items-center gap-3 border-b border-d-line-soft px-4 py-3 text-[13px] last:border-0">
                    <FileText size={15} className="text-d-text-3" />
                    <span className="flex-1 text-d-text">{d}</span>
                    <span className="text-d-text-3">{e.name}</span>
                  </div>
                )),
              )}
            </div>
          ) : (
            <ScopedMessages accent="var(--tenant-ink)" className="h-[calc(100dvh-140px)] min-h-[520px]" />
          )}
        </FamilyShell>
      </div>
    </div>
  );
}

function FormationProgress({ forms, name, brandName, checklists }: { forms: Formation[]; name: string; brandName: string; checklists: React.ReactNode[] }) {
  const f = forms[0];
  return (
    <div className="space-y-10">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-d-text-3">Corporate Solution · {brandName}</div>
        <h1 className="mt-2 font-serif text-[30px] leading-tight text-d-text">Welcome, {name}.</h1>
        <p className="mt-2 max-w-[520px] text-[14px] text-d-text-2">
          {f ? `${f.company} is being formed. Your client portal opens as soon as the company is incorporated.` : "Start your company formation to open your client portal."}
        </p>
        {f && (
          <ol className="mt-8 space-y-0">
            {STAGES.map((s, i) => {
              const at = STAGES.indexOf(f.stage);
              const done = i < at || f.stage === "Post-formation";
              const now = i === at;
              return (
                <li key={s} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <span
                      className={cx(
                        "flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold",
                        done ? "bg-ink-900 text-white" : now ? "border-2 border-ink-900 text-d-text" : "border border-d-line-strong text-d-text-3",
                      )}
                    >
                      {done ? <Check size={12} strokeWidth={3} /> : i + 1}
                    </span>
                    {i < STAGES.length - 1 && <span className={cx("w-px flex-1", done ? "bg-ink-900" : "bg-d-line")} style={{ minHeight: 22 }} />}
                  </div>
                  <div className="pb-5">
                    <div className={cx("text-[14px]", now ? "font-semibold text-d-text" : done ? "text-d-text" : "text-d-text-3")}>{s}</div>
                    {now && <div className="text-[12px] text-d-text-3">In progress · submitted {when(f.submitted)}</div>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <Link href="/incorporate" className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-d-text hover:underline">
          {f ? "Review your application" : "Start your application"} <ArrowRight size={13} />
        </Link>
      </div>
      {checklists.length > 0 && <div className="space-y-8">{checklists}</div>}
      <div>
        <div className="mb-2 text-[13px] font-semibold text-d-text">Messages</div>
        <ScopedMessages accent="var(--tenant-ink)" className="h-[560px]" />
      </div>
    </div>
  );
}
