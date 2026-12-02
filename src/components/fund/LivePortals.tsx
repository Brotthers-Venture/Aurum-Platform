"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { cx } from "@/components/ui";
import { useDesk } from "@/lib/desk";
import { getOrg, type Org } from "@/lib/orgs-store";
import { BankAccounts } from "@/components/bank/BankAccounts";
import { date, money, moneyShort, pct } from "@/lib/format";
import { fromCents, listCloses, listCommitments, listFunds, listInvestors, type LiveClose, type LiveCommitment, type LiveFund, type LiveInvestor } from "@/lib/register-store";

/*
 * Portals on the shared database, first step: a GP sees its funds and who has committed; an investor sees its
 * commitments. The database decides what each person can read. Capital accounts, notices and statements follow
 * when capital activity moves to the database.
 */

const cur = (f?: Pick<LiveFund, "base_currency"> | null) => (f?.base_currency === "BRL" ? "BRL" : "USD") as "USD" | "BRL";
const th = "px-4 py-2.5 text-left text-[10.5px] font-bold uppercase tracking-[0.12em] text-stone-500";
const td = "px-4 py-3";

function Shell({ logo, name, nav, children }: { logo?: string; name: string; nav?: ReactNode; children: ReactNode }) {
  return (
    <div className="ws ws-light ws-bridge ws-portal min-h-dvh bg-d-bg">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex h-16 max-w-[1080px] items-center justify-between gap-6 px-8">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- the GP's own logo, stored with its organisation */}
            {logo ? <img src={logo} alt="" className="h-8 max-w-[160px] object-contain" /> : null}
            <span className="text-[15px] font-semibold text-ink-900">{name}</span>
          </div>
          <div className="flex items-center gap-6 text-[13px]">
            {nav}
            <Link href="/login" className="font-medium text-stone-500 hover:text-ink-900">
              Sign out
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1080px] space-y-6 px-8 py-10">{children}</main>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="rounded-[10px] border border-stone-200 bg-white px-6 py-12 text-center text-[13px] text-stone-600">{children}</div>;
}

function Box({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-[10px] border border-stone-200 bg-white">
      <header className="flex items-center justify-between gap-4 border-b border-stone-200 px-4 py-3">
        <h2 className="text-[14px] font-semibold text-ink-900">{title}</h2>
        {right && <div className="text-[12px] text-stone-500">{right}</div>}
      </header>
      {children}
    </section>
  );
}

/* ───────────────────────── GP ───────────────────────── */

export function LiveGpPortal({ gpId }: { gpId: string }) {
  const mode = useDesk().mode;
  const [org, setOrg] = useState<Org | null | undefined>(undefined);
  const [funds, setFunds] = useState<LiveFund[] | null>(null);
  const [commits, setCommits] = useState<LiveCommitment[]>([]);
  const [closes, setCloses] = useState<LiveClose[]>([]);
  const [tab, setTab] = useState<"funds" | "banking">("funds");
  useEffect(() => {
    if (mode !== "live") return;
    let on = true;
    void (async () => {
      const [o, fs, cs] = await Promise.all([getOrg(gpId), listFunds(gpId).catch(() => []), listCommitments().catch(() => [])]);
      const ks = (await Promise.all(fs.map((f) => listCloses(f.id).catch(() => [])))).flat();
      if (!on) return;
      setOrg(o);
      setFunds(fs);
      setCommits(cs);
      setCloses(ks);
    })();
    return () => {
      on = false;
    };
  }, [mode, gpId]);

  if (mode === "connecting") return <div className="min-h-dvh bg-d-bg" />;
  if (mode !== "live")
    return (
      <Shell name="Manager portal">
        <Notice>
          This portal opens once you&apos;re signed in.{" "}
          <Link href="/login" className="font-semibold text-ink-900 underline">
            Sign in
          </Link>
        </Notice>
      </Shell>
    );
  if (org === undefined) return <div className="min-h-dvh bg-d-bg" />;
  if (!org)
    return (
      <Shell name="Manager portal">
        <Notice>This portal isn&apos;t available to your account. If you think it should be, ask your administrator.</Notice>
      </Shell>
    );

  const nav = (
    <nav className="flex gap-5">
      {(["funds", "banking"] as const).map((t) => (
        <button key={t} onClick={() => setTab(t)} className={cx("font-semibold", tab === t ? "text-ink-900" : "text-stone-500 hover:text-ink-900")}>
          {t === "funds" ? "Funds" : "Banking"}
        </button>
      ))}
    </nav>
  );
  return (
    <Shell logo={org.brand.logo} name={org.name} nav={nav}>
      {tab === "banking" ? (
        <div className="rounded-[10px] border border-stone-200 bg-white p-5">
          <BankAccounts org={org.id} funds={(funds ?? []).map((f) => f.short_name || f.name)} compact />
        </div>
      ) : (
        <>
          <h1 className="text-[24px] font-semibold tracking-[-0.015em] text-ink-900">Your funds</h1>
          {funds && !funds.length && <Notice>No funds on the platform yet. Your administrator adds them, with each investor&apos;s commitment.</Notice>}
          {(funds ?? []).map((f) => {
            const list = commits.filter((c) => c.fund_id === f.id).sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents));
            const total = list.reduce((a, c) => a + fromCents(c.amount_cents), 0);
            const fc = closes.filter((k) => k.fund_id === f.id);
            return (
              <Box
                key={f.id}
                title={f.name}
                right={`${f.status} · ${moneyShort(total, cur(f))} committed${f.target_size ? ` · ${pct(total / Number(f.target_size))} of target` : ""}`}
              >
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-stone-200">
                      <th className={th}>Investor</th>
                      <th className={th}>Type</th>
                      <th className={th}>Close</th>
                      <th className={cx(th, "text-right")}>Commitment</th>
                      <th className={cx(th, "text-right")}>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((c) => {
                      const k = fc.find((x) => x.id === c.close_id);
                      return (
                        <tr key={c.id} className="border-b border-stone-100 last:border-0">
                          <td className={cx(td, "font-semibold text-ink-900")}>{c.investors?.legal_name ?? "Investor"}</td>
                          <td className={cx(td, "text-stone-600")}>{c.investors?.investor_type}</td>
                          <td className={cx(td, "text-stone-600")}>{k ? `${k.sequence === 1 ? "First close" : `Close ${k.sequence}`} · ${date(k.close_date)}` : "—"}</td>
                          <td className={cx(td, "num text-right text-ink-900")}>{money(fromCents(c.amount_cents), cur(f), { decimals: 0 })}</td>
                          <td className={cx(td, "num text-right text-stone-600")}>{total ? pct(fromCents(c.amount_cents) / total) : "—"}</td>
                        </tr>
                      );
                    })}
                    {!list.length && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-stone-500">
                          No commitments recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </Box>
            );
          })}
        </>
      )}
    </Shell>
  );
}

/* ───────────────────────── investor ───────────────────────── */

export function LiveLpPortal() {
  const mode = useDesk().mode;
  const [me, setMe] = useState<LiveInvestor[] | null>(null);
  const [commits, setCommits] = useState<LiveCommitment[]>([]);
  const [funds, setFunds] = useState<LiveFund[]>([]);
  useEffect(() => {
    if (mode !== "live") return;
    let on = true;
    void (async () => {
      const [i, c, f] = await Promise.all([listInvestors().catch(() => []), listCommitments().catch(() => []), listFunds().catch(() => [])]);
      if (!on) return;
      setMe(i);
      setCommits(c);
      setFunds(f);
    })();
    return () => {
      on = false;
    };
  }, [mode]);
  const fundOf = useMemo(() => new Map(funds.map((f) => [f.id, f])), [funds]);

  if (me === null) return <div className="min-h-dvh bg-d-bg" />;
  const name = me.map((i) => i.legal_name).join(" · ") || "Your investments";
  return (
    <Shell name={name}>
      <h1 className="text-[24px] font-semibold tracking-[-0.015em] text-ink-900">Your commitments</h1>
      {!me.length && <Notice>Your account isn&apos;t linked to an investor record yet. Your administrator links it once your subscription is accepted.</Notice>}
      {me.length > 0 && !commits.length && <Notice>No commitments recorded yet.</Notice>}
      {commits.length > 0 && (
        <Box title="Funds">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-stone-200">
                <th className={th}>Fund</th>
                <th className={th}>Manager</th>
                <th className={th}>Status</th>
                <th className={cx(th, "text-right")}>Commitment</th>
              </tr>
            </thead>
            <tbody>
              {commits.map((c) => {
                const f = fundOf.get(c.fund_id) ?? null;
                return (
                  <tr key={c.id} className="border-b border-stone-100 last:border-0">
                    <td className={cx(td, "font-semibold text-ink-900")}>{f?.name ?? c.funds?.name ?? c.fund_id}</td>
                    <td className={cx(td, "text-stone-600")}>{f?.gp_name ?? "—"}</td>
                    <td className={cx(td, "text-stone-600")}>{f?.status ?? "—"}</td>
                    <td className={cx(td, "num text-right text-ink-900")}>{money(fromCents(c.amount_cents), cur(f ?? c.funds), { decimals: 0 })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Box>
      )}
      <p className="text-[12px] text-stone-500">Capital calls, distributions and your capital account statements will appear here as the fund issues them.</p>
    </Shell>
  );
}
