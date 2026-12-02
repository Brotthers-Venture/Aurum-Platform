"use client";
/* eslint-disable @next/next/no-img-element -- logos are data URLs saved with the organisation */

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ImageUp, Plus, X } from "lucide-react";
import { cx } from "@/components/ui";
import { useDesk } from "@/lib/desk";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { createOrg, readImage, updateOrg, useOrgs, getOrg, type Org, type OrgKind } from "@/lib/orgs-store";
import { ActionButton, Card, GhostButton, ModuleHeader, Pill, Toast, field, fieldLabel, fmtDate, useToast } from "@/components/firm/kit";
import { useEffect } from "react";
import { BankAccounts } from "@/components/bank/BankAccounts";
import { Membership } from "@/components/billing/LiveBilling";
import { GpFunds, useGpFundNames } from "@/components/fund/LiveRegister";

/* Organisations created on the platform: GPs (Fund Solution → GPs), multi-family office tenants (Tenants) and their
   clients. Signed in to the database these replace the sample lists; in the demo the sample lists stay. */

const slugFrom = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);
const isHex = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);

/** Shows `live` when signed in to the shared database, the sample `children` in the demo, nothing while it checks. */
export function LiveOrSample({ live, children }: { live: ReactNode; children: ReactNode }) {
  const mode = useDesk().mode;
  if (mode === "connecting") return <div className="min-h-[40vh]" />;
  return <>{mode === "live" ? live : children}</>;
}

function OrgMark({ o, size = 40 }: { o: Org; size?: number }) {
  if (o.brand.logo) return <img src={o.brand.logo} alt="" style={{ height: size, maxWidth: size * 4 }} className="object-contain" />;
  return (
    <span
      className="flex items-center justify-center rounded-[8px] text-[13px] font-semibold"
      style={{ width: size, height: size, background: o.brand.primary ?? "#1F3A5F", color: "#fff" }}
    >
      {o.name.slice(0, 2).toUpperCase()}
    </span>
  );
}

function StatusPill({ s }: { s: Org["status"] }) {
  return <Pill tone={s === "Live" ? "good" : s === "Paused" ? "neutral" : "gold"}>{s}</Pill>;
}

/** The list of organisations of one kind, from the database. */
export function OrgList({ kind, empty, newHref }: { kind: OrgKind; empty: string; newHref?: string }) {
  const orgs = useOrgs(true, kind);
  if (!orgs) return <div className="min-h-[30vh]" />;
  if (!orgs.length)
    return (
      <Card className="px-6 py-14 text-center">
        <p className="text-[13.5px] text-stone-600">{empty}</p>
        {newHref && (
          <Link href={newHref} className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-ink-900 px-4 text-[13px] font-semibold text-white">
            <Plus size={14} /> Start onboarding
          </Link>
        )}
      </Card>
    );
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {orgs.map((o) => (
        <Link key={o.id} href={`/admin/organization/${o.id}`} className="block rounded-[12px] border border-stone-200 bg-white p-5 hover:border-stone-400">
          <div className="flex items-start justify-between gap-3">
            <OrgMark o={o} />
            <StatusPill s={o.status} />
          </div>
          <div className="mt-4 text-[15px] font-semibold text-ink-900">{o.name}</div>
          <div className="text-[12px] text-stone-500">
            {[o.legal_name, o.jurisdiction].filter(Boolean).join(" · ")} · since {fmtDate(o.created_at)}
          </div>
        </Link>
      ))}
    </div>
  );
}

/** Fund Solution → GPs when signed in: the GPs onboarded on the platform. */
export function LiveGps() {
  return (
    <div className="space-y-6">
      <ModuleHeader
        title="GPs"
        action={
          <Link href="/admin/fund/gps/new" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-ink-900 px-4 text-[13px] font-semibold text-white">
            <Plus size={14} /> New GP client
          </Link>
        }
      />
      <p className="max-w-[720px] text-[13px] text-stone-600">Fund managers onboarded on the platform. Each has its own branded GP portal and investor portal.</p>
      <OrgList kind="gp" empty="No GPs yet. Onboard the first fund manager to see it here." newHref="/admin/fund/gps/new" />
    </div>
  );
}

/* ───────────────────────── tenants ───────────────────────── */

function ImagePick({ label, value, onChange, dark }: { label: string; value?: string; onChange: (v?: string) => void; dark?: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div>
      <span className={fieldLabel}>{label}</span>
      <div
        className={cx("relative flex h-[88px] items-center justify-center rounded-[10px] border border-dashed", dark ? "border-stone-500 bg-ink-900" : "border-stone-300 bg-white")}
      >
        {value ? (
          <>
            <img src={value} alt="" className="max-h-[56px] max-w-[80%] object-contain" />
            <button type="button" onClick={() => onChange(undefined)} className="absolute right-2 top-2 rounded-full bg-white/90 p-1 text-stone-600" aria-label="Remove">
              <X size={12} />
            </button>
          </>
        ) : (
          <label className={cx("flex cursor-pointer flex-col items-center gap-1 text-[12px]", dark ? "text-white/70" : "text-stone-500")}>
            <ImageUp size={18} />
            <span className="font-semibold">Upload SVG or PNG</span>
            <input
              type="file"
              accept="image/svg+xml,image/png"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                void readImage(f).then(
                  (u) => (setProblem(null), onChange(u)),
                  (er: Error) => setProblem(er.message),
                );
              }}
            />
          </label>
        )}
      </div>
      {problem && <span className="mt-1 block text-[12px] text-[#9A4422]">{problem}</span>}
    </div>
  );
}

/** Tenants: multi-family offices that run the platform under their own brand. */
export function TenantsDesk() {
  const live = useDesk().mode === "live";
  const admin = usePreviewRole().signedIn?.role === "platform_admin";
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);
  const [toast, flash] = useToast();
  return (
    <div className="space-y-6">
      <Toast text={toast} />
      <ModuleHeader
        title="Tenants"
        action={
          live && admin && !adding ? (
            <ActionButton color="var(--tenant-ink)" onClick={() => setAdding(true)}>
              <Plus size={14} /> New tenant
            </ActionButton>
          ) : undefined
        }
      />
      <p className="max-w-[720px] text-[13px] text-stone-600">
        Multi-family offices that run the platform under their own brand. Their team works in their own console with the Multi-Family Office solution; their families see the client
        portal in the tenant&apos;s brand.
      </p>
      {!live ? (
        <Card className="px-6 py-10 text-center text-[13px] text-stone-600">
          Sign in to the database to onboard tenants. The demo shows its sample tenants under Brand & white label.
        </Card>
      ) : (
        <>
          {adding && (
            <NewTenant
              onCancel={() => setAdding(false)}
              onDone={(name) => {
                setAdding(false);
                setVersion((v) => v + 1);
                flash(`${name} onboarded`);
              }}
            />
          )}
          <Versioned key={version}>
            <OrgList kind="tenant" empty="No tenants yet." />
          </Versioned>
        </>
      )}
    </div>
  );
}
const Versioned = ({ children }: { children: ReactNode }) => <>{children}</>;

function NewTenant({ onCancel, onDone }: { onCancel: () => void; onDone: (name: string) => void }) {
  const [name, setName] = useState("");
  const [legal, setLegal] = useState("");
  const [id, setId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [jurisdiction, setJurisdiction] = useState("");
  const [primary, setPrimary] = useState("#1C2B33");
  const [secondary, setSecondary] = useState("#8C6B3F");
  const [logo, setLogo] = useState<string>();
  const [logoDark, setLogoDark] = useState<string>();
  const [headline, setHeadline] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const slug = idTouched ? id : slugFrom(name);
  const ok = name.trim().length >= 2 && /^[a-z0-9-]{2,30}$/.test(slug) && isHex(primary) && isHex(secondary) && /^\S+@\S+\.\S+$/.test(contactEmail);
  return (
    <Card className="p-6">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return setError("Complete the name, address name, colours and contact email.");
          setSaving(true);
          const err = await createOrg({
            id: slug,
            kind: "tenant",
            name: name.trim(),
            legal_name: legal.trim(),
            entity_type: "",
            jurisdiction: jurisdiction.trim(),
            tenant_id: null,
            brand: { primary, secondary, logo, logoDark, headline: headline.trim() || undefined },
            details: { contactName: contactName.trim(), contactEmail: contactEmail.trim() },
          });
          setSaving(false);
          if (err) return setError(err);
          onDone(name.trim());
        }}
        className="space-y-5"
      >
        <div className="text-[15px] font-semibold text-ink-900">New tenant</div>
        <div className="grid grid-cols-3 gap-4">
          <label>
            <span className={fieldLabel}>Name shown</span>
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mapahex" autoFocus />
          </label>
          <label>
            <span className={fieldLabel}>Legal name</span>
            <input className={field} value={legal} onChange={(e) => setLegal(e.target.value)} placeholder="As registered" />
          </label>
          <label>
            <span className={fieldLabel}>Address name</span>
            <input
              className={field}
              value={slug}
              onChange={(e) => {
                setIdTouched(true);
                setId(slugFrom(e.target.value));
              }}
            />
          </label>
          <label>
            <span className={fieldLabel}>Jurisdiction</span>
            <input className={field} value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} placeholder="e.g. Florida, US" />
          </label>
          <label>
            <span className={fieldLabel}>Main contact</span>
            <input className={field} value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </label>
          <label>
            <span className={fieldLabel}>Contact email</span>
            <input className={field} value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          </label>
        </div>
        <div className="grid grid-cols-[1fr_1fr_1fr_1fr] gap-4">
          <label>
            <span className={fieldLabel}>Main colour</span>
            <div className="flex gap-2">
              <input type="color" value={isHex(primary) ? primary : "#000000"} onChange={(e) => setPrimary(e.target.value)} className="h-9 w-10 rounded border border-stone-300" />
              <input className={field} value={primary} onChange={(e) => setPrimary(e.target.value)} />
            </div>
          </label>
          <label>
            <span className={fieldLabel}>Accent colour</span>
            <div className="flex gap-2">
              <input
                type="color"
                value={isHex(secondary) ? secondary : "#000000"}
                onChange={(e) => setSecondary(e.target.value)}
                className="h-9 w-10 rounded border border-stone-300"
              />
              <input className={field} value={secondary} onChange={(e) => setSecondary(e.target.value)} />
            </div>
          </label>
          <ImagePick label="Logo for light pages" value={logo} onChange={setLogo} />
          <ImagePick label="Logo for dark surfaces" value={logoDark} onChange={setLogoDark} dark />
        </div>
        <label className="block">
          <span className={fieldLabel}>Sign-in headline (optional)</span>
          <input className={field} value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="e.g. Your family's affairs, in one place." />
        </label>
        <div className="flex items-center gap-3">
          <ActionButton color="var(--tenant-ink)" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Onboard tenant"}
          </ActionButton>
          <GhostButton onClick={onCancel}>Cancel</GhostButton>
          {error && <span className="text-[12.5px] text-[#9A4422]">{error}</span>}
        </div>
      </form>
    </Card>
  );
}

/* ───────────────────────── one organisation ───────────────────────── */

export function OrgProfile({ id }: { id: string }) {
  const live = useDesk().mode;
  const admin = usePreviewRole().signedIn?.role === "platform_admin";
  const [org, setOrg] = useState<Org | null | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const [toast, flash] = useToast();
  useEffect(() => {
    if (live !== "live") return;
    let on = true;
    void getOrg(id).then((o) => on && setOrg(o));
    return () => {
      on = false;
    };
  }, [id, live, version]);
  if (live === "connecting" || (live === "live" && org === undefined)) return <div className="min-h-[40vh]" />;
  if (live !== "live" || !org)
    return <Card className="px-6 py-10 text-center text-[13px] text-stone-600">This organisation isn&apos;t on the platform, or you don&apos;t have access to it.</Card>;
  const kindLabel = org.kind === "gp" ? "GP" : org.kind === "tenant" ? "Tenant" : "Client";
  const back = org.kind === "gp" ? "/admin/fund/gps" : org.kind === "tenant" ? "/admin/tenants" : "/admin/multi-family";
  const d = org.details as Record<string, string | null>;
  return (
    <div className="space-y-6">
      <Toast text={toast} />
      <Link href={back} className="text-[12px] text-stone-500 hover:text-ink-900">
        ← {org.kind === "gp" ? "GPs" : org.kind === "tenant" ? "Tenants" : "Families"}
      </Link>
      <div className="flex items-start justify-between gap-6">
        <div className="flex items-center gap-4">
          <OrgMark o={org} size={48} />
          <div>
            <div className="text-[11.5px] text-stone-500">{kindLabel}</div>
            <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-ink-900">{org.name}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill s={org.status} />
          {admin && (
            <select
              value={org.status}
              onChange={async (e) => {
                const err = await updateOrg(org.id, { status: e.target.value as Org["status"] });
                flash(err ?? `Status set to ${e.target.value}`);
                setVersion((v) => v + 1);
              }}
              className="h-9 rounded-[8px] border border-stone-200 bg-white px-2 text-[12.5px]"
              aria-label="Status"
            >
              {["Onboarding", "Live", "Paused"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 text-[13px] font-semibold text-ink-900">Details</div>
          <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-[12.5px]">
            {(
              [
                ["Legal name", org.legal_name],
                ["Entity type", org.entity_type],
                ["Jurisdiction", org.jurisdiction],
                ["Address name", org.id],
                ["Main contact", [d.contactName, d.contactEmail].filter(Boolean).join(" · ")],
                ["Regulatory status", d.regulatory],
                ["Portal", d.portal],
                ["Onboarded", fmtDate(org.created_at)],
              ] as [string, string | null | undefined][]
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-stone-500">{k}</dt>
                  <dd className="text-ink-900">{v}</dd>
                </div>
              ))}
          </dl>
        </Card>
        <Card className="p-5">
          <div className="mb-3 text-[13px] font-semibold text-ink-900">Brand</div>
          <div className="flex items-center gap-4">
            {[org.brand.primary, org.brand.secondary].filter(Boolean).map((c) => (
              <span key={c} className="flex items-center gap-2 text-[12px] text-stone-600">
                <span className="h-6 w-6 rounded-[6px] border border-stone-200" style={{ background: c }} /> {c}
              </span>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="flex h-[72px] items-center justify-center rounded-[8px] border border-stone-200 bg-white">
              {org.brand.logo ? (
                <img src={org.brand.logo} alt="" className="max-h-[44px] max-w-[80%] object-contain" />
              ) : (
                <span className="text-[12px] text-stone-400">No logo</span>
              )}
            </div>
            <div className="flex h-[72px] items-center justify-center rounded-[8px]" style={{ background: org.brand.primary ?? "#1F3A5F" }}>
              {org.brand.logoDark ? (
                <img src={org.brand.logoDark} alt="" className="max-h-[44px] max-w-[80%] object-contain" />
              ) : (
                <span className="text-[12px] text-white/60">No logo</span>
              )}
            </div>
          </div>
        </Card>
      </div>
      {org.kind === "gp" && <GpFunds gp={org.id} />}
      {org.kind === "gp" && <GpBank gp={org.id} />}
      {org.kind === "client" && (
        <Card className="p-5">
          <BankAccounts org={org.id} />
        </Card>
      )}
      {org.kind === "client" && !org.tenant_id && (
        <Card className="p-5">
          <Membership org={org.id} staffView />
        </Card>
      )}
      {org.kind === "tenant" && (
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink-900">Its clients</div>
          <TenantClients tenant={org.id} />
        </div>
      )}
      <Card className="p-5 text-[12.5px] text-stone-600">
        People get access to {org.name} in{" "}
        <Link href="/admin/people" className="font-semibold text-ink-900 underline decoration-stone-300 underline-offset-2">
          People
        </Link>
        : create their account in Supabase, then choose {org.name} as their organisation.
      </Card>
    </div>
  );
}

function TenantClients({ tenant }: { tenant: string }) {
  const all = useOrgs(true, "client");
  const mine = (all ?? []).filter((o) => o.tenant_id === tenant);
  if (!all) return null;
  if (!mine.length) return <Card className="px-5 py-6 text-[12.5px] text-stone-500">No clients yet. The tenant&apos;s team adds its families from their own console.</Card>;
  return (
    <Card>
      <ul className="divide-y divide-stone-100">
        {mine.map((o) => (
          <li key={o.id} className="flex items-center justify-between px-5 py-3 text-[13px]">
            <span className="font-semibold text-ink-900">{o.name}</span>
            <StatusPill s={o.status} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** A GP's bank accounts, each labelled with one of its funds on the register. */
function GpBank({ gp }: { gp: string }) {
  const names = useGpFundNames(gp);
  return (
    <Card className="p-5">
      <BankAccounts org={gp} funds={names ?? []} />
    </Card>
  );
}
