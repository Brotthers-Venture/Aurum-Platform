"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { Button, ButtonLink, KeyValue, PageHeader, Panel, Stat, StatRow, cx } from "@/components/ui";
import { Pill, Toast, field, fieldLabel, td, th, useToast } from "@/components/firm/kit";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { useOrgs } from "@/lib/orgs-store";
import { date, money, moneyShort, pct } from "@/lib/format";
import {
  FUND_STATUSES,
  INVESTOR_TYPES,
  KYC,
  LEGAL_FORMS,
  TAX_FORMS,
  addClose,
  addCommitment,
  createFund,
  createInvestor,
  fromCents,
  getFund,
  listCloses,
  listCommitments,
  listFunds,
  listInvestors,
  setCommitment,
  updateFund,
  updateInvestor,
  type FundInput,
  type InvestorInput,
  type LiveClose,
  type LiveCommitment,
  type LiveFund,
  type LiveInvestor,
} from "@/lib/register-store";

/* The fund register on the shared database: funds by GP, investors, closes and commitments. */

type Cur = "USD" | "BRL";
const cur = (f: Pick<LiveFund, "base_currency">): Cur => (f.base_currency === "BRL" ? "BRL" : "USD");
const num = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
const danger = "text-[12.5px] text-[var(--d-neg,#9A4422)]";

/** The firm's fund staff change the register; everyone else who can see it reads it. */
function useCanEdit() {
  const role = usePreviewRole().signedIn?.role;
  return role === "platform_admin" || role === "fund_accountant" || role === "fund_services_head";
}

/** Loads once per key (and again on reload). */
function useLoad<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let on = true;
    load().then(
      (d) => on && (setData(d), setError(null)),
      (e: Error) => on && setError(e.message),
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says what the load depends on
  }, [key, version]);
  return { data, error, reload: () => setVersion((v) => v + 1) };
}

function Empty({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-5 py-10 text-center text-[13px] text-stone-500">
        {children}
      </td>
    </tr>
  );
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className={fieldLabel}>{label}</span>
      {children}
    </label>
  );
}

/* ───────────────────────── Funds ───────────────────────── */

export function LiveFunds() {
  const canEdit = useCanEdit();
  const funds = useLoad(() => listFunds(), "all");
  const commits = useLoad(() => listCommitments(), "all");
  const totals = useMemo(() => {
    const m = new Map<string, { cents: number; lps: number }>();
    for (const c of commits.data ?? []) {
      const t = m.get(c.fund_id) ?? { cents: 0, lps: 0 };
      m.set(c.fund_id, { cents: t.cents + Number(c.amount_cents), lps: t.lps + 1 });
    }
    return m;
  }, [commits.data]);
  const byGp = useMemo(() => {
    const g = new Map<string, LiveFund[]>();
    for (const f of funds.data ?? []) {
      const k = f.organizations?.name ?? f.gp_name ?? "No GP";
      g.set(k, [...(g.get(k) ?? []), f]);
    }
    return [...g.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [funds.data]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Funds"
        actions={
          canEdit && (
            <ButtonLink href="/admin/fund/funds/new">
              <Plus size={14} strokeWidth={2} /> New fund
            </ButtonLink>
          )
        }
      />
      {funds.error && <p className={danger}>{funds.error}</p>}
      {funds.data && !funds.data.length && (
        <Panel>
          <div className="px-5 py-12 text-center text-[13px] text-stone-500">
            No funds yet. Onboard the GP first, then add its fund here.
            {canEdit && (
              <div className="mt-4">
                <ButtonLink href="/admin/fund/funds/new" variant="secondary">
                  <Plus size={14} /> New fund
                </ButtonLink>
              </div>
            )}
          </div>
        </Panel>
      )}
      {byGp.map(([gp, fs]) => (
        <Panel key={gp} title={gp} flush>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-stone-200">
                {["Fund", "Structure", "Status", "Investors", "Committed", "Target"].map((h, i) => (
                  <th key={h} className={cx(th, i >= 3 && "text-right")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fs.map((f) => {
                const t = totals.get(f.id);
                return (
                  <tr key={f.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                    <td className={td}>
                      <Link href={`/admin/fund/funds/${f.id}`} className="font-semibold text-ink-900 hover:underline">
                        {f.name}
                      </Link>
                      {f.vintage && <span className="ml-2 text-stone-500">{f.vintage}</span>}
                    </td>
                    <td className={cx(td, "text-stone-600")}>
                      {f.legal_form}, {f.domicile} · {cur(f)}
                    </td>
                    <td className={td}>
                      <Pill tone={f.status === "Liquidated" ? "neutral" : f.status === "Fundraising" ? "gold" : "good"}>{f.status}</Pill>
                    </td>
                    <td className={cx(td, "num text-right text-stone-600")}>{t?.lps ?? 0}</td>
                    <td className={cx(td, "num text-right text-ink-900")}>{moneyShort(fromCents(t?.cents ?? 0), cur(f))}</td>
                    <td className={cx(td, "num text-right text-stone-600")}>{f.target_size ? moneyShort(Number(f.target_size), cur(f)) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      ))}
    </div>
  );
}

/* ───────────────────────── fund form ───────────────────────── */

type FundDraft = {
  gp: string;
  name: string;
  short: string;
  form: string;
  domicile: string;
  currency: Cur;
  vintage: string;
  strategy: string;
  status: string;
  target: string;
  fee: string;
  carry: string;
  hurdle: string;
  term: string;
  auditor: string;
  bank: string;
  lei: string;
};

const draftOf = (f?: LiveFund | null, gp = ""): FundDraft => ({
  gp: f?.gp_org ?? gp,
  name: f?.name ?? "",
  short: f?.short_name ?? "",
  form: f?.legal_form ?? LEGAL_FORMS[0],
  domicile: f?.domicile ?? "",
  currency: f ? cur(f) : "USD",
  vintage: f?.vintage ? String(f.vintage) : String(new Date().getFullYear()),
  strategy: f?.strategy ?? "",
  status: f?.status ?? "Fundraising",
  target: f?.target_size ? String(f.target_size) : "",
  fee: f?.management_fee ?? "",
  carry: f ? String(Number(f.carry_rate) * 100) : "20",
  hurdle: f ? String(Number(f.hurdle_rate) * 100) : "8",
  term: f?.term ?? "",
  auditor: f?.auditor ?? "",
  bank: f?.bank ?? "",
  lei: f?.lei ?? "",
});

function FundForm({ initial, gp, onSaved, onCancel }: { initial?: LiveFund | null; gp?: string; onSaved: (id: string) => void; onCancel?: () => void }) {
  const gps = useOrgs(true, "gp");
  const [d, setD] = useState<FundDraft>(() => draftOf(initial, gp));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof FundDraft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!d.gp) return setError("Choose the GP. Onboard it under GPs first if it isn't listed.");
        if (!d.name.trim() || !d.domicile.trim()) return setError("Enter the fund's legal name and where it is domiciled.");
        const carry = num(d.carry) / 100;
        const hurdle = num(d.hurdle) / 100;
        if (carry < 0 || carry > 0.5 || hurdle < 0 || hurdle > 0.5) return setError("Carry and hurdle are percentages between 0 and 50.");
        const row: FundInput = {
          gp_org: d.gp,
          name: d.name.trim(),
          short_name: d.short.trim() || null,
          legal_form: d.form,
          domicile: d.domicile.trim(),
          base_currency: d.currency,
          vintage: d.vintage ? Number(d.vintage) : null,
          strategy: d.strategy.trim() || null,
          status: d.status as LiveFund["status"],
          target_size: d.target ? num(d.target) : null,
          manager_name: null,
          management_fee: d.fee.trim() || null,
          carry_rate: carry,
          hurdle_rate: hurdle,
          term: d.term.trim() || null,
          auditor: d.auditor.trim() || null,
          bank: d.bank.trim() || null,
          lei: d.lei.trim().toUpperCase() || null,
        };
        const gpName = gps?.find((g) => g.id === d.gp)?.name ?? "";
        setBusy(true);
        setError(null);
        try {
          if (initial) {
            await updateFund(initial.id, { ...row, gp_name: gpName });
            onSaved(initial.id);
          } else onSaved(await createFund(row, gpName));
        } catch (er) {
          setError((er as Error).message);
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="GP">
          <select className={field} value={d.gp} onChange={set("gp")} disabled={!!initial}>
            <option value="">{gps?.length ? "Choose…" : "No GPs onboarded yet"}</option>
            {(gps ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Legal name" className="md:col-span-2">
          <input className={field} value={d.name} onChange={set("name")} placeholder="e.g. Example Capital Fund I, L.P." autoFocus={!initial} />
        </Field>
        <Field label="Short name">
          <input className={field} value={d.short} onChange={set("short")} placeholder="e.g. Example I" />
        </Field>
        <Field label="Structure">
          <select className={field} value={d.form} onChange={set("form")}>
            {LEGAL_FORMS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Domicile">
          <input className={field} value={d.domicile} onChange={set("domicile")} placeholder="e.g. Delaware" />
        </Field>
        <Field label="Currency">
          <select className={field} value={d.currency} onChange={set("currency")} disabled={!!initial}>
            <option value="USD">US dollar</option>
            <option value="BRL">Brazilian real</option>
          </select>
        </Field>
        <Field label="Vintage">
          <input className={field} value={d.vintage} onChange={set("vintage")} inputMode="numeric" />
        </Field>
        <Field label="Status">
          <select className={field} value={d.status} onChange={set("status")}>
            {FUND_STATUSES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Strategy">
          <input className={field} value={d.strategy} onChange={set("strategy")} placeholder="e.g. Lower mid-market buyout" />
        </Field>
        <Field label={`Target size (${d.currency})`}>
          <input className={field} value={d.target} onChange={set("target")} inputMode="decimal" />
        </Field>
        <Field label="Term">
          <input className={field} value={d.term} onChange={set("term")} placeholder="e.g. 10 years + 2 × 1" />
        </Field>
      </div>
      <div className="grid gap-4 border-t border-stone-200 pt-5 md:grid-cols-3">
        <Field label="Management fee, as the LPA states it">
          <input className={field} value={d.fee} onChange={set("fee")} placeholder="e.g. 2.0% on commitments, then invested capital" />
        </Field>
        <Field label="Carried interest (%)">
          <input className={field} value={d.carry} onChange={set("carry")} inputMode="decimal" />
        </Field>
        <Field label="Preferred return (%)">
          <input className={field} value={d.hurdle} onChange={set("hurdle")} inputMode="decimal" />
        </Field>
        <Field label="Auditor">
          <input className={field} value={d.auditor} onChange={set("auditor")} />
        </Field>
        <Field label="Bank">
          <input className={field} value={d.bank} onChange={set("bank")} />
        </Field>
        <Field label="LEI (if it has one)">
          <input className={field} value={d.lei} onChange={set("lei")} maxLength={20} />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : initial ? "Save changes" : "Add fund"}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {error && <span className={danger}>{error}</span>}
      </div>
    </form>
  );
}

export function NewFund() {
  const router = useRouter();
  const gp = useSearchParams().get("gp") ?? undefined;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={<Link href="/admin/fund/funds">← Funds</Link>} title="New fund" />
      <Panel>
        <div className="p-5">
          <FundForm gp={gp} onSaved={(id) => router.push(`/admin/fund/funds/${id}`)} />
        </div>
      </Panel>
    </div>
  );
}

/* ───────────────────────── a fund ───────────────────────── */

export function LiveFundPage({ id }: { id: string }) {
  const canEdit = useCanEdit();
  const fund = useLoad(() => getFund(id), id);
  const closes = useLoad(() => listCloses(id), id);
  const commits = useLoad(() => listCommitments({ fund: id }), id);
  const [editing, setEditing] = useState(false);
  const [toast, flash] = useToast();
  if (fund.error) return <p className={danger}>{fund.error}</p>;
  if (fund.data === undefined) return <div className="py-16 text-center text-[13px] text-stone-500">Loading…</div>;
  const f = fund.data;
  if (!f)
    return (
      <div className="py-16 text-center text-[13px] text-stone-500">
        This fund isn&apos;t on the register, or you don&apos;t have access to it.{" "}
        <Link href="/admin/fund/funds" className="font-semibold text-ink-900 underline">
          All funds
        </Link>
      </div>
    );
  const c = cur(f);
  const list = commits.data ?? [];
  const committed = list.reduce((a, x) => a + fromCents(x.amount_cents), 0);
  const reload = () => (fund.reload(), closes.reload(), commits.reload());

  return (
    <div className="space-y-6">
      <Toast text={toast} />
      <PageHeader
        eyebrow={
          <span>
            <Link href="/admin/fund/funds">Funds</Link>
            {f.gp_org && (
              <>
                {" · "}
                <Link href={`/admin/organization/${f.gp_org}`}>{f.organizations?.name ?? f.gp_name}</Link>
              </>
            )}
          </span>
        }
        title={f.name}
        actions={<Pill tone={f.status === "Fundraising" ? "gold" : f.status === "Liquidated" ? "neutral" : "good"}>{f.status}</Pill>}
      />
      <StatRow cols={4}>
        <Stat label="Committed" value={moneyShort(committed, c)} sub={f.target_size ? `${pct(committed / Number(f.target_size))} of target` : undefined} />
        <Stat label="Investors" value={String(list.length)} />
        <Stat label="Closes" value={String(closes.data?.length ?? 0)} sub={f.first_close ? `First ${date(f.first_close)}` : "None scheduled"} />
        <Stat label="Target" value={f.target_size ? moneyShort(Number(f.target_size), c) : "—"} sub={`${f.legal_form}, ${f.domicile}`} />
      </StatRow>

      <Commitments
        fund={f}
        closes={closes.data ?? []}
        list={list}
        canEdit={canEdit}
        onChange={(msg) => {
          reload();
          flash(msg);
        }}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel
          title="Details and terms"
          actions={
            canEdit &&
            !editing && (
              <button onClick={() => setEditing(true)} className="font-medium text-stone-500 hover:text-ink-900 hover:underline">
                Edit
              </button>
            )
          }
        >
          <div className="px-5 py-3">
            {editing ? (
              <div className="py-2">
                <FundForm
                  initial={f}
                  onCancel={() => setEditing(false)}
                  onSaved={() => {
                    setEditing(false);
                    reload();
                    flash("Fund updated");
                  }}
                />
              </div>
            ) : (
              <KeyValue
                items={[
                  ["Short name", f.short_name ?? "—"],
                  ["Structure", `${f.legal_form}, ${f.domicile}`],
                  ["Currency", c === "BRL" ? "Brazilian real" : "US dollar"],
                  ["Vintage", f.vintage ? String(f.vintage) : "—"],
                  ["Strategy", f.strategy ?? "—"],
                  ["Term", f.term ?? "—"],
                  ["Management fee", f.management_fee ?? "—"],
                  ["Carried interest", pct(Number(f.carry_rate), 0)],
                  ["Preferred return", pct(Number(f.hurdle_rate), 0)],
                  ["Auditor", f.auditor ?? "—"],
                  ["Bank", f.bank ?? "—"],
                  ["LEI", f.lei ?? "—"],
                ]}
              />
            )}
          </div>
        </Panel>
        <Closes fund={f} closes={closes.data ?? []} list={list} canEdit={canEdit} onChange={(m) => (reload(), flash(m))} />
      </div>
      <p className="text-[12px] text-stone-500">Capital calls, distributions and each investor&apos;s capital account are the next part of the fund books on the database.</p>
    </div>
  );
}

function Closes({ fund, closes, list, canEdit, onChange }: { fund: LiveFund; closes: LiveClose[]; list: LiveCommitment[]; canEdit: boolean; onChange: (m: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [when, setWhen] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel
      title="Closes"
      actions={
        canEdit &&
        !adding && (
          <button onClick={() => setAdding(true)} className="font-medium text-stone-500 hover:text-ink-900 hover:underline">
            Schedule a close
          </button>
        )
      }
    >
      <ul className="divide-y divide-stone-100">
        {closes.map((c) => {
          const at = list.filter((x) => x.close_id === c.id);
          return (
            <li key={c.id} className="flex items-center justify-between gap-4 px-5 py-3 text-[13px]">
              <div>
                <div className="font-semibold text-ink-900">
                  {c.sequence === 1 ? "First close" : `Close ${c.sequence}`} · {date(c.close_date)}
                </div>
                <div className="text-[12px] text-stone-500">
                  {at.length} {at.length === 1 ? "investor" : "investors"} ·{" "}
                  {money(
                    at.reduce((a, x) => a + fromCents(x.amount_cents), 0),
                    cur(fund),
                    { decimals: 0 },
                  )}
                </div>
              </div>
              <Pill tone={c.status === "Posted" ? "good" : "neutral"}>{c.status}</Pill>
            </li>
          );
        })}
        {!closes.length && !adding && <li className="px-5 py-6 text-center text-[13px] text-stone-500">No closes yet. Schedule the first close to record commitments.</li>}
      </ul>
      {adding && (
        <form
          className="flex items-end gap-2 border-t border-stone-200 px-5 py-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!when) return setError("Choose the close date.");
            try {
              await addClose(fund.id, when);
              setAdding(false);
              setWhen("");
              onChange(`Close ${closes.length + 1} scheduled for ${date(when)}`);
            } catch (er) {
              setError((er as Error).message);
            }
          }}
        >
          <Field label="Close date" className="flex-1">
            <input type="date" className={field} value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
          <Button type="submit">Schedule</Button>
          <Button type="button" variant="secondary" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </form>
      )}
      {error && <p className={cx(danger, "px-5 pb-3")}>{error}</p>}
    </Panel>
  );
}

function Commitments({ fund, closes, list, canEdit, onChange }: { fund: LiveFund; closes: LiveClose[]; list: LiveCommitment[]; canEdit: boolean; onChange: (m: string) => void }) {
  const c = cur(fund);
  const total = list.reduce((a, x) => a + fromCents(x.amount_cents), 0);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const closeName = (id: string) => {
    const k = closes.find((x) => x.id === id);
    return k ? (k.sequence === 1 ? "First close" : `Close ${k.sequence}`) : "—";
  };
  return (
    <Panel
      title="Investors and commitments"
      flush
      actions={
        canEdit &&
        !adding && (
          <button onClick={() => setAdding(true)} className="inline-flex items-center gap-1 font-medium text-stone-500 hover:text-ink-900 hover:underline">
            <Plus size={13} /> Add a commitment
          </button>
        )
      }
    >
      {adding && (
        <AddCommitment
          fund={fund}
          closes={closes}
          taken={list.map((x) => x.investor_id)}
          onCancel={() => setAdding(false)}
          onSaved={(m) => {
            setAdding(false);
            onChange(m);
          }}
        />
      )}
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-stone-200">
            {["Investor", "Type", "Tax form", "KYC", "Close", "Commitment", "Share", ""].map((h, i) => (
              <th key={i} className={cx(th, (i === 5 || i === 6) && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...list]
            .sort((a, b) => Number(b.amount_cents) - Number(a.amount_cents))
            .map((x) => (
              <tr key={x.id} className="border-b border-stone-100 last:border-0">
                <td className={cx(td, "font-semibold text-ink-900")}>
                  {x.investors?.legal_name ?? x.investor_id}
                  {x.investors?.jurisdiction && <span className="ml-2 font-normal text-stone-500">{x.investors.jurisdiction}</span>}
                </td>
                <td className={cx(td, "text-stone-600")}>{x.investors?.investor_type}</td>
                <td className={cx(td, "text-stone-600")}>{x.investors?.tax_form}</td>
                <td className={td}>
                  <Pill tone={x.investors?.kyc_status === "Clear" ? "good" : x.investors?.kyc_status === "Expiring" ? "warn" : "gold"}>{x.investors?.kyc_status ?? "—"}</Pill>
                </td>
                <td className={cx(td, "text-stone-600")}>{closeName(x.close_id)}</td>
                <td className={cx(td, "num text-right text-ink-900")}>
                  {editing === x.id ? (
                    <form
                      className="flex justify-end gap-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await setCommitment(x.id, num(amount));
                          setEditing(null);
                          setError(null);
                          onChange(`Commitment changed to ${money(num(amount), c, { decimals: 0 })}`);
                        } catch (er) {
                          setError((er as Error).message);
                        }
                      }}
                    >
                      <input className={cx(field, "h-8 w-[140px] text-right")} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus inputMode="decimal" />
                      <Button size="sm" type="submit">
                        Save
                      </Button>
                    </form>
                  ) : (
                    money(fromCents(x.amount_cents), c, { decimals: 0 })
                  )}
                </td>
                <td className={cx(td, "num text-right text-stone-600")}>{total ? pct(fromCents(x.amount_cents) / total) : "—"}</td>
                <td className={cx(td, "text-right")}>
                  {canEdit && editing !== x.id && (
                    <button onClick={() => (setEditing(x.id), setAmount(String(fromCents(x.amount_cents))))} className="text-[12px] text-stone-500 hover:text-ink-900">
                      Change
                    </button>
                  )}
                  {editing === x.id && (
                    <button onClick={() => setEditing(null)} className="text-[12px] text-stone-500 hover:text-ink-900">
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
          {!list.length && <Empty cols={8}>{closes.length ? "No commitments yet." : "No commitments yet. Schedule the first close, then add each investor's commitment."}</Empty>}
        </tbody>
        {list.length > 0 && (
          <tfoot>
            <tr className="border-t border-stone-200">
              <td className={cx(td, "font-semibold text-ink-900")} colSpan={5}>
                Total
              </td>
              <td className={cx(td, "num text-right font-semibold text-ink-900")}>{money(total, c, { decimals: 0 })}</td>
              <td className={cx(td, "num text-right text-stone-600")}>100%</td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
      {error && <p className={cx(danger, "px-5 pb-3")}>{error}</p>}
    </Panel>
  );
}

function AddCommitment({ fund, closes, taken, onCancel, onSaved }: { fund: LiveFund; closes: LiveClose[]; taken: string[]; onCancel: () => void; onSaved: (m: string) => void }) {
  const investors = useLoad(() => listInvestors(), "all");
  const [investor, setInvestor] = useState("");
  const [creating, setCreating] = useState(false);
  const [close, setClose] = useState(closes.at(-1)?.id ?? "");
  const [newClose, setNewClose] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const free = (investors.data ?? []).filter((i) => !taken.includes(i.id));
  return (
    <div className="space-y-4 border-b border-stone-200 bg-stone-50/60 px-5 py-5">
      {creating ? (
        <div>
          <div className="mb-3 text-[13px] font-semibold text-ink-900">New investor</div>
          <InvestorForm
            onCancel={() => setCreating(false)}
            onSaved={(id) => {
              investors.reload();
              setInvestor(id);
              setCreating(false);
            }}
          />
        </div>
      ) : (
        <form
          className="grid items-end gap-3 md:grid-cols-[1.4fr_1fr_1fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!investor) return setError("Choose the investor, or add a new one.");
            if (!close && !newClose) return setError("Choose the close, or give the date of a new one.");
            setBusy(true);
            setError(null);
            try {
              const closeId = close || (await addClose(fund.id, newClose));
              await addCommitment(fund.id, investor, closeId, num(amount));
              const who = investors.data?.find((i) => i.id === investor)?.legal_name ?? "Investor";
              onSaved(`${who}: ${money(num(amount), cur(fund), { decimals: 0 })} committed`);
            } catch (er) {
              setError((er as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field label="Investor">
            <select className={field} value={investor} onChange={(e) => (e.target.value === "+new" ? setCreating(true) : setInvestor(e.target.value))} autoFocus>
              <option value="">{investors.data ? "Choose…" : "Loading…"}</option>
              {free.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.legal_name}
                </option>
              ))}
              <option value="+new">+ New investor…</option>
            </select>
          </Field>
          <Field label="Close">
            <select className={field} value={close} onChange={(e) => setClose(e.target.value)}>
              {closes.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.sequence === 1 ? "First close" : `Close ${k.sequence}`} · {date(k.close_date)}
                </option>
              ))}
              <option value="">{closes.length ? "A new close…" : "First close…"}</option>
            </select>
            {!close && <input type="date" className={cx(field, "mt-2")} value={newClose} onChange={(e) => setNewClose(e.target.value)} aria-label="New close date" />}
          </Field>
          <Field label={`Commitment (${cur(fund)})`}>
            <input className={cx(field, "text-right")} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0" />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Add"}
            </Button>
            <Button type="button" variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {error && <p className={danger}>{error}</p>}
    </div>
  );
}

/* ───────────────────────── investors ───────────────────────── */

function InvestorForm({ initial, onSaved, onCancel }: { initial?: LiveInvestor; onSaved: (id: string) => void; onCancel: () => void }) {
  const [d, setD] = useState({
    name: initial?.legal_name ?? "",
    type: initial?.investor_type ?? "Pension plan",
    jurisdiction: initial?.jurisdiction ?? "",
    tax: initial?.tax_form ?? "W-9",
    kyc: initial?.kyc_status ?? "Pending",
    contact: initial?.contact ?? "",
    email: initial?.email ?? "",
    address: (initial?.address ?? []).join("\n"),
    rm: initial?.relationship_manager ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!d.name.trim() || !d.jurisdiction.trim()) return setError("Enter the investor's legal name and jurisdiction.");
        if (d.email && !/^\S+@\S+\.\S+$/.test(d.email.trim())) return setError("Check the email address.");
        const row: InvestorInput = {
          legal_name: d.name.trim(),
          investor_type: d.type,
          jurisdiction: d.jurisdiction.trim(),
          tax_form: d.tax as InvestorInput["tax_form"],
          kyc_status: d.kyc as InvestorInput["kyc_status"],
          contact: d.contact.trim() || null,
          email: d.email.trim() || null,
          address: d.address.trim()
            ? d.address
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
            : null,
          relationship_manager: d.rm.trim() || null,
        };
        setBusy(true);
        setError(null);
        try {
          if (initial) {
            await updateInvestor(initial.id, row);
            onSaved(initial.id);
          } else onSaved(await createInvestor(row));
        } catch (er) {
          setError((er as Error).message);
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Legal name" className="md:col-span-2">
          <input className={field} value={d.name} onChange={set("name")} autoFocus />
        </Field>
        <Field label="Type">
          <select className={field} value={d.type} onChange={set("type")}>
            {INVESTOR_TYPES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Jurisdiction">
          <input className={field} value={d.jurisdiction} onChange={set("jurisdiction")} placeholder="e.g. New York, US" />
        </Field>
        <Field label="Tax form">
          <select className={field} value={d.tax} onChange={set("tax")}>
            {TAX_FORMS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="KYC">
          <select className={field} value={d.kyc} onChange={set("kyc")}>
            {KYC.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Contact">
          <input className={field} value={d.contact} onChange={set("contact")} />
        </Field>
        <Field label="Email for notices">
          <input className={field} value={d.email} onChange={set("email")} type="email" />
        </Field>
        <Field label="Relationship manager">
          <input className={field} value={d.rm} onChange={set("rm")} />
        </Field>
        <Field label="Mailing address, one line each" className="md:col-span-3">
          <textarea className={cx(field, "h-[72px] py-2")} value={d.address} onChange={set("address")} />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : initial ? "Save changes" : "Add investor"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        {error && <span className={danger}>{error}</span>}
      </div>
    </form>
  );
}

export function LiveInvestors() {
  const canEdit = useCanEdit();
  const investors = useLoad(() => listInvestors(), "all");
  const commits = useLoad(() => listCommitments(), "all");
  const [mode, setMode] = useState<"list" | "new" | string>("list");
  const [toast, flash] = useToast();
  const byInvestor = useMemo(() => {
    const m = new Map<string, LiveCommitment[]>();
    for (const c of commits.data ?? []) m.set(c.investor_id, [...(m.get(c.investor_id) ?? []), c]);
    return m;
  }, [commits.data]);
  const editing = investors.data?.find((i) => i.id === mode);
  return (
    <div className="space-y-6">
      <Toast text={toast} />
      <PageHeader
        eyebrow="Administration"
        title="Investors"
        actions={
          canEdit &&
          mode === "list" && (
            <Button onClick={() => setMode("new")}>
              <Plus size={14} strokeWidth={2} /> New investor
            </Button>
          )
        }
      />
      {(mode === "new" || editing) && (
        <Panel title={editing ? editing.legal_name : "New investor"}>
          <div className="p-5">
            <InvestorForm
              initial={editing}
              onCancel={() => setMode("list")}
              onSaved={() => {
                setMode("list");
                investors.reload();
                flash(editing ? "Investor updated" : "Investor added");
              }}
            />
          </div>
        </Panel>
      )}
      {investors.error && <p className={danger}>{investors.error}</p>}
      <Panel flush>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-stone-200">
              {["Investor", "Type", "Jurisdiction", "Tax form", "KYC", "Funds", ""].map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(investors.data ?? []).map((i) => {
              const cs = byInvestor.get(i.id) ?? [];
              return (
                <tr key={i.id} className="border-b border-stone-100 last:border-0">
                  <td className={cx(td, "font-semibold text-ink-900")}>
                    {i.legal_name}
                    {i.email && <div className="text-[12px] font-normal text-stone-500">{i.email}</div>}
                  </td>
                  <td className={cx(td, "text-stone-600")}>{i.investor_type}</td>
                  <td className={cx(td, "text-stone-600")}>{i.jurisdiction}</td>
                  <td className={cx(td, "text-stone-600")}>{i.tax_form}</td>
                  <td className={td}>
                    <Pill tone={i.kyc_status === "Clear" ? "good" : i.kyc_status === "Expiring" ? "warn" : "gold"}>{i.kyc_status}</Pill>
                  </td>
                  <td className={cx(td, "text-stone-600")}>
                    {cs.length
                      ? cs.map((c, n) => (
                          <span key={c.id}>
                            {n > 0 && ", "}
                            <Link href={`/admin/fund/funds/${c.fund_id}`} className="hover:underline">
                              {c.funds?.short_name ?? c.funds?.name ?? c.fund_id}
                            </Link>{" "}
                            <span className="num text-stone-500">{moneyShort(fromCents(c.amount_cents), c.funds?.base_currency === "BRL" ? "BRL" : "USD")}</span>
                          </span>
                        ))
                      : "—"}
                  </td>
                  <td className={cx(td, "text-right")}>
                    {canEdit && (
                      <button onClick={() => setMode(i.id)} className="text-[12px] text-stone-500 hover:text-ink-900">
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {investors.data && !investors.data.length && <Empty cols={7}>No investors yet. Add them here, or from a fund when recording a commitment.</Empty>}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

/* ───────────────────────── a GP's funds (on its organisation page) ───────────────────────── */

export function GpFunds({ gp }: { gp: string }) {
  const canEdit = useCanEdit();
  const funds = useLoad(() => listFunds(gp), gp);
  return (
    <Panel
      title="Funds"
      actions={
        canEdit && (
          <Link href={`/admin/fund/funds/new?gp=${gp}`} className="font-medium text-stone-500 hover:text-ink-900 hover:underline">
            New fund
          </Link>
        )
      }
    >
      <ul className="divide-y divide-stone-100">
        {(funds.data ?? []).map((f) => (
          <li key={f.id} className="flex items-center justify-between px-5 py-3 text-[13px]">
            <Link href={`/admin/fund/funds/${f.id}`} className="font-semibold text-ink-900 hover:underline">
              {f.name}
            </Link>
            <span className="text-stone-500">
              {f.legal_form}, {f.domicile} · {f.status}
            </span>
          </li>
        ))}
        {funds.data && !funds.data.length && <li className="px-5 py-6 text-center text-[13px] text-stone-500">No funds yet.</li>}
      </ul>
    </Panel>
  );
}

/** The GP's fund short names, for labelling its bank accounts. */
export function useGpFundNames(gp: string) {
  const funds = useLoad(() => listFunds(gp), gp);
  return funds.data?.map((f) => f.short_name || f.name);
}
