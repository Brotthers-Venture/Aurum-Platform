"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Hash, Maximize2, Minus, Plus } from "lucide-react";
import { cx } from "@/components/ui";
import { fundById, funds, type Fund } from "@/lib/data";
import { money, moneyShort, date } from "@/lib/format";
import { TODAY } from "@/lib/accounting/engine";
import { bankPosition, useStatements } from "@/lib/bank-statements";
import { accountsState, blockers, ledgerCash, ledgerNav, progressOf, structureFor, type FundStructure, type ItemStatus, type Node } from "@/lib/nav-admin";

/** The ledger NAV shown beside a period: the quarter end before it, or today when no period is set up. */
const lastNavDate = (st: FundStructure) => (st.period ? "2026-06-30" : TODAY);

const NW = 232;
const NH = 118;
const GAP = 22;

const itemTone: Record<ItemStatus, string> = {
  Approved: "text-[var(--color-up)]",
  Received: "text-ink-900",
  "Not due": "text-stone-500",
  Late: "text-negative",
  Missing: "text-negative",
};

/**
 * NAV Administration — Overview. The vehicle's structure for the period: each company shows what it owes the
 * period (accounts, operating data, valuation) and whether it stops the NAV from being made official.
 */
export function NavOverview() {
  const params = useSearchParams();
  const router = useRouter();
  const fundId = funds.some((f) => f.id === params.get("fund")) ? params.get("fund")! : "fip-horizonte";
  return <FundNav key={fundId} fundId={fundId} onFund={(id) => router.replace(`/admin/fund/nav?fund=${id}`)} />;
}

function FundNav({ fundId, onFund }: { fundId: string; onFund: (id: string) => void }) {
  const fund = fundById(fundId)!;
  const st = structureFor(fundId);
  const companies = st.nodes.filter((n) => n.kind === "company");
  const [view, setView] = useState<"map" | "list">("map");
  const [sel, setSel] = useState(companies.find((c) => blockers(c).length)?.id ?? st.nodes[0].id);
  const p = progressOf(st.nodes);
  const blocking = companies.filter((c) => blockers(c).length);
  const node = st.nodes.find((n) => n.id === sel) ?? st.nodes[0];
  const navDate = lastNavDate(st);
  const nav = ledgerNav(fundId, navDate);

  return (
    <div className="space-y-5">
      {/* header: vehicle, period, classification in words */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <label className="flex items-center gap-2 text-[12px] text-stone-500">
            NAV administration ·
            <select
              aria-label="Fund"
              value={fundId}
              onChange={(e) => onFund(e.target.value)}
              className="h-7 max-w-[300px] rounded-[6px] border border-stone-200 bg-white px-1.5 text-[12.5px] font-semibold text-ink-900"
            >
              {funds.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.shortName}
                </option>
              ))}
            </select>
          </label>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.015em] text-ink-900">{fund.shortName}</h1>
          <p className="mt-1 text-[13px] text-stone-600">
            {st.period
              ? `${st.period.label} · ${st.period.frequency.toLowerCase()} · valuation date ${date(st.period.valuationDate)} · approval due ${date(st.period.approvalDeadline)} · publication ${date(st.period.publication)}`
              : `${fund.legalForm} · ${fund.currency} · no NAV period set up yet`}
          </p>
        </div>
        <div className="text-right">
          <div className="inline-flex items-center rounded-full border border-stone-300 px-2.5 py-1 text-[12px] font-semibold text-ink-900">
            {st.period
              ? `Preliminary NAV not calculated — ${blocking.length} ${blocking.length === 1 ? "company blocks" : "companies block"} it`
              : "No NAV period — companies not registered"}
          </div>
          <div className="mt-2 text-[12.5px] text-stone-500">
            Ledger NAV at {date(navDate)} <span className="num font-semibold text-ink-900">{money(nav, fund.currency)}</span>
          </div>
        </div>
      </div>

      {st.demo ? (
        <p className="rounded-[6px] border border-dashed border-stone-300 px-3 py-2 text-[12px] text-stone-600">
          Prototype for review. The vehicle, its currency, the ledger NAV, fund cash and each company&apos;s cost come from the platform&apos;s records. Ownership, documents,
          exceptions and valuation statuses are demo data until the entity registry is in the database.
        </p>
      ) : (
        <p className="rounded-[6px] border border-dashed border-stone-300 px-3 py-2 text-[12px] text-stone-600">
          These companies are the investments on this fund&apos;s capital calls, with their cost. Registering them (ownership, accountant, what each sends per period) and opening a
          NAV period come with the entity registry in the database.
        </p>
      )}

      <FundCash fund={fund} />

      {/* progress strip: each step of the period */}
      {st.period && (
        <ol className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
          {[
            { label: "Documents received", value: `${p.received} of ${p.items}`, done: p.received / Math.max(1, p.items), bad: false },
            { label: "Accounts approved", value: `${p.accountsApproved} of ${p.companies}`, done: p.accountsApproved / Math.max(1, p.companies), bad: false },
            { label: "Exceptions open", value: String(p.open), done: p.open ? 1 : 0, bad: p.open > 0 },
            { label: "Valuations approved", value: `${p.valued} of ${p.companies}`, done: p.valued / Math.max(1, p.companies), bad: false },
            { label: "NAV approval", value: "Not started", done: 0, bad: false },
          ].map((x) => (
            <li key={x.label}>
              <span className="block h-1 overflow-hidden rounded-full bg-stone-100">
                <span className={cx("block h-full rounded-full", x.bad ? "bg-negative" : "bg-[var(--color-up)]")} style={{ width: `${Math.round(x.done * 100)}%` }} />
              </span>
              <span className="mt-1.5 block text-[12px] text-stone-500">{x.label}</span>
              <span className={cx("num block text-[14px] font-semibold", x.bad ? "text-negative" : "text-ink-900")}>{x.value}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[15px] font-semibold text-ink-900">Structure</h2>
        <span className="text-[12px] text-stone-500">
          {st.period ? "Red outline: the company stops the NAV from becoming official." : `${companies.length} investments from the capital calls.`}
        </span>
        <div role="group" aria-label="View" className="ml-auto flex rounded-[8px] border border-stone-200 p-0.5">
          {(["map", "list"] as const).map((v) => (
            <button
              key={v}
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cx("h-7 rounded-[6px] px-3 text-[12.5px]", view === v ? "bg-stone-100 font-semibold text-ink-900" : "text-stone-500 hover:text-ink-900")}
            >
              {v === "map" ? "Map" : "List"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          {view === "map" ? (
            <>
              <StructureMap st={st} fund={fund} nav={nav} navDate={navDate} sel={sel} onSel={setSel} />
              {/* phones get the list: the map needs width to be readable */}
              <div className="md:hidden">
                <StructureList st={st} fund={fund} sel={sel} onSel={setSel} />
              </div>
            </>
          ) : (
            <StructureList st={st} fund={fund} sel={sel} onSel={setSel} />
          )}
        </div>
        <CompanyPanel n={node} st={st} />
      </div>
    </div>
  );
}

/**
 * Fund cash: what the fund's own books say (ledger account 1000) beside what the bank statements say, and the
 * difference. SPE cash is not here: it sits inside each company and reaches the fund through its valuation.
 */
function FundCash({ fund }: { fund: Fund }) {
  const statements = useStatements();
  const pos = bankPosition(statements, fund.id);
  const cash = ledgerCash(fund.id);
  const recorded = pos.accounts.length - pos.missing.length;
  const diff = recorded ? cash - pos.total : 0;
  const matched = recorded > 0 && !pos.missing.length && Math.abs(diff) < 0.005;
  return (
    <section aria-label="Fund cash" className="grid gap-x-6 gap-y-2 rounded-[10px] border border-stone-200 px-4 py-3 text-[12.5px] sm:grid-cols-[repeat(3,auto)_1fr]">
      <div>
        <div className="text-stone-500">Fund cash · ledger at {date(TODAY)}</div>
        <div className="num text-[15px] font-semibold text-ink-900">{money(cash, fund.currency)}</div>
      </div>
      <div>
        <div className="text-stone-500">Bank statements{pos.asOf ? ` · as of ${date(pos.asOf)}` : ""}</div>
        <div className="num text-[15px] font-semibold text-ink-900">{recorded ? money(pos.total, fund.currency) : "None recorded"}</div>
      </div>
      <div>
        <div className="text-stone-500">Difference</div>
        <div className={cx("num text-[15px] font-semibold", !recorded ? "text-stone-500" : matched ? "text-[var(--color-up)]" : "text-negative")}>
          {recorded ? money(diff, fund.currency) : "—"}
        </div>
      </div>
      <p className="self-center text-stone-600 sm:text-right">
        {!pos.accounts.length
          ? "No bank account on file for this fund."
          : matched
            ? "Reconciled to the bank."
            : pos.missing.length
              ? `Not reconciled: no statement recorded for ${pos.missing.map((a) => `${a.institution} ••${a.mask}`).join(", ")}. `
              : "Not reconciled: the books and the bank differ. "}
        <Link href="/admin/fund/banking" className="font-semibold text-ink-900 hover:underline">
          Banking
        </Link>
      </p>
    </section>
  );
}

function StructureMap({ st, fund, nav, navDate, sel, onSel }: { st: FundStructure; fund: Fund; nav: number; navDate: string; sel: string; onSel: (id: string) => void }) {
  const ccy = fund.currency;
  const kids = st.nodes.filter((n) => n.kind === "company");
  const W = kids.length * (NW + GAP) - GAP + 8;
  const fx = W / 2 - NW / 2;
  const rowY = 200;
  const H = rowY + NH + 8;
  const fundNode = st.nodes[0];
  // The map is drawn at its natural size (100%) so a small structure isn't blown up to fill the box;
  // zoom changes that size, and Fit sizes it to the box.
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const step = (d: number) => setZoom((z) => Math.min(2, Math.max(0.4, Math.round((z + d) * 10) / 10)));
  const fit = () => {
    const w = (box.current?.clientWidth ?? W) - 24;
    setZoom(Math.min(2, Math.max(0.4, Math.floor((w / W) * 100) / 100)));
  };
  // A structure wider than the box starts fitted; a small one stays at 100%.
  useEffect(() => {
    const w = (box.current?.clientWidth ?? W) - 24;
    if (W > w) setZoom(Math.max(0.4, Math.floor((w / W) * 100) / 100));
  }, [W]);
  const btn = "flex h-7 w-7 items-center justify-center rounded-[6px] text-stone-500 hover:bg-stone-100 hover:text-ink-900 disabled:opacity-40";
  return (
    <div className="relative rounded-[10px] border border-stone-200 max-md:hidden">
      <div role="group" aria-label="Zoom" className="absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-[8px] border border-stone-200 bg-white p-0.5">
        <button aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.4} onClick={() => step(-0.1)} className={btn}>
          <Minus size={14} />
        </button>
        <button
          aria-label="Reset to 100%"
          title="Reset to 100%"
          onClick={() => setZoom(1)}
          className="num h-7 min-w-[46px] rounded-[6px] px-1 text-[12px] font-semibold text-ink-900 hover:bg-stone-100"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button aria-label="Zoom in" title="Zoom in" disabled={zoom >= 2} onClick={() => step(0.1)} className={btn}>
          <Plus size={14} />
        </button>
        <button aria-label="Fit to the box" title="Fit to the box" onClick={fit} className={btn}>
          <Maximize2 size={13} />
        </button>
      </div>
      <div ref={box} className="overflow-auto p-3 pt-12" style={{ maxHeight: 640 }}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W * zoom} height={H * zoom} className="mx-auto block shrink-0" role="img" aria-label="Ownership structure of the vehicle">
          {kids.map((c, i) => {
            const x2 = 4 + i * (NW + GAP) + NW / 2;
            const x1 = W / 2;
            const y1 = 4 + 92;
            const y2 = rowY;
            const my = (y1 + y2) / 2;
            return (
              <g key={c.id}>
                <path d={`M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`} fill="none" stroke="var(--d-text-3)" strokeWidth={1.2} />
                <rect x={x2 - 24} y={my + 8} width={48} height={18} rx={9} fill="var(--d-bg)" stroke="var(--d-line)" />
                <text x={x2} y={my + 21} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--d-text)">
                  {c.pct !== undefined ? `${c.pct}%` : "?"}
                </text>
              </g>
            );
          })}
          <g onClick={() => onSel(fundNode.id)} className="cursor-pointer">
            <rect
              x={fx}
              y={4}
              width={NW}
              height={92}
              rx={8}
              fill="var(--d-surface)"
              stroke={sel === fundNode.id ? "var(--tenant-accent)" : "var(--d-line-strong)"}
              strokeWidth={sel === fundNode.id ? 2 : 1}
            />
            <text x={fx + 14} y={28} fontSize={13} fontWeight={600} fill="var(--d-text)">
              {fund.shortName}
            </text>
            <text x={fx + 14} y={46} fontSize={11.5} fill="var(--d-text-2)">
              {fund.legalForm.length > 30 ? fund.legalForm.slice(0, 29) + "…" : fund.legalForm} · {ccy}
            </text>
            <text x={fx + 14} y={66} fontSize={11.5} fill="var(--d-text-2)">
              Ledger NAV {moneyShort(nav, ccy)}
            </text>
            <text x={fx + 14} y={84} fontSize={11.5} fill="var(--d-text-3)">
              at {date(navDate)}
            </text>
          </g>
          {kids.map((c, i) => {
            const x = 4 + i * (NW + GAP);
            const b = blockers(c);
            const on = sel === c.id;
            const acc = accountsState(c);
            return (
              <g key={c.id} onClick={() => onSel(c.id)} className="cursor-pointer" role="button" aria-label={`${c.name}${b.length ? ", blocks the NAV" : ""}`}>
                <rect
                  x={x}
                  y={rowY}
                  width={NW}
                  height={NH}
                  rx={8}
                  fill="var(--d-surface)"
                  stroke={b.length && c.registered !== false ? "var(--d-neg, #c0392b)" : on ? "var(--tenant-accent)" : "var(--d-line-strong)"}
                  strokeDasharray={c.registered === false ? "5 4" : undefined}
                  strokeWidth={on || (b.length && c.registered !== false) ? 2 : 1}
                />
                <text x={x + 12} y={rowY + 22} fontSize={12} fontWeight={600} fill="var(--d-text)">
                  {c.name.length > 30 ? c.name.slice(0, 29) + "…" : c.name}
                </text>
                <text x={x + 12} y={rowY + 40} fontSize={11} fill="var(--d-text-2)">
                  Cost {moneyShort(c.cost ?? 0, ccy)}
                  {c.loan ? ` + loan ${moneyShort(c.loan, ccy)}` : ""}
                </text>
                <text x={x + 12} y={rowY + 56} fontSize={11} fill="var(--d-text-3)">
                  {c.registered === false ? "Ownership not recorded" : c.metric}
                </text>
                <text
                  x={x + 12}
                  y={rowY + 76}
                  fontSize={11}
                  fill={acc === "Approved" ? "var(--color-up)" : acc === "Late or missing" ? "var(--d-neg, #c0392b)" : "var(--d-text-2)"}
                >
                  Accounts: {acc}
                </text>
                <text x={x + 12} y={rowY + 92} fontSize={11} fill={c.valuation?.status === "Approved" ? "var(--color-up)" : "var(--d-text-2)"}>
                  Valuation: {c.valuation?.status ?? "—"}
                </text>
                {b.length > 0 && (
                  <text x={x + 12} y={rowY + 108} fontSize={11} fontWeight={600} fill={c.registered === false ? "var(--d-text-3)" : "var(--d-neg, #c0392b)"}>
                    {c.registered === false ? "Not registered" : `Blocks NAV · ${b[0]}`}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function StructureList({ st, fund, sel, onSel }: { st: FundStructure; fund: Fund; sel: string; onSel: (id: string) => void }) {
  const ccy = fund.currency;
  const companies = st.nodes.filter((n) => n.kind === "company");
  return (
    <div className="overflow-x-auto rounded-[10px] border border-stone-200">
      <table className="w-full min-w-[720px] text-[12.5px]">
        <thead>
          <tr className="border-b border-stone-200 text-left text-[11.5px] text-stone-500">
            <th className="px-4 py-2.5 font-semibold">Company</th>
            <th className="px-2 py-2.5 text-right font-semibold">Owned</th>
            <th className="px-2 py-2.5 text-right font-semibold">Cost</th>
            <th className="px-2 py-2.5 font-semibold">Accounts</th>
            <th className="px-2 py-2.5 font-semibold">Valuation</th>
            <th className="px-4 py-2.5 font-semibold">Stops the NAV</th>
          </tr>
        </thead>
        <tbody>
          {companies.map((c) => {
            const b = blockers(c);
            return (
              <tr
                key={c.id}
                onClick={() => onSel(c.id)}
                className={cx("cursor-pointer border-b border-stone-100 last:border-0 hover:bg-stone-100/60", sel === c.id && "bg-stone-100")}
              >
                <td className="px-4 py-2.5 font-semibold text-ink-900">{c.name}</td>
                <td className="num px-2 py-2.5 text-right">{c.pct !== undefined ? `${c.pct}%` : "—"}</td>
                <td className="num px-2 py-2.5 text-right">{money((c.cost ?? 0) + (c.loan ?? 0), ccy)}</td>
                <td className="px-2 py-2.5">{accountsState(c)}</td>
                <td className="px-2 py-2.5">{c.valuation?.status ?? "—"}</td>
                <td className={cx("px-4 py-2.5", b.length && c.registered !== false ? "font-semibold text-negative" : "text-stone-500")}>{b.length ? b.join(" · ") : "No"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CompanyPanel({ n, st }: { n: Node; st: FundStructure }) {
  const period = st.period?.label ?? "No period";
  const b = blockers(n);
  return (
    <aside className="h-fit rounded-[10px] border border-stone-200" aria-label={n.name}>
      <div className="border-b border-stone-200 px-4 py-3">
        <h3 className="text-[14px] font-semibold text-ink-900">{n.name}</h3>
        <p className="mt-0.5 text-[12px] text-stone-500">
          {n.kind === "fund"
            ? `Fund-level items · ${period}`
            : n.registered === false
              ? `Investment on the capital calls · cost ${money(n.cost ?? 0, fundById(st.fundId)!.currency)}`
              : `${n.pct}% · ${n.instrument} · ${period}`}
        </p>
        {b.length > 0 && n.registered !== false && <p className="mt-2 text-[12px] font-semibold text-negative">Stops the NAV: {b.join(" · ")}</p>}
        {n.registered === false && (
          <p className="mt-2 text-[12px] text-stone-600">
            Not registered yet. Registering it records its legal name and tax ID, who owns it and how, its accountant and valuer, and what it sends each period.
          </p>
        )}
      </div>

      {n.items.length > 0 && (
        <section className="px-4 py-3">
          <h4 className="text-[12px] font-semibold text-stone-500">Requested for the period</h4>
          <ul className="mt-1.5">
            {n.items.map((i) => (
              <li key={i.id} className="flex items-baseline justify-between gap-3 border-b border-stone-100 py-1.5 text-[12.5px] last:border-0">
                <span className="min-w-0">
                  <span className="block text-ink-900">{i.label}</span>
                  <span className="block text-[11.5px] text-stone-500">
                    {i.who} · due {date(i.due)}
                  </span>
                </span>
                <span className={cx("shrink-0 font-semibold", itemTone[i.status])}>{i.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {n.exceptions.length > 0 && (
        <section className="border-t border-stone-200 px-4 py-3">
          <h4 className="text-[12px] font-semibold text-stone-500">Exceptions</h4>
          <ul className="mt-1.5 space-y-2">
            {n.exceptions.map((e) => (
              <li key={e.id} className="text-[12.5px]">
                <span className={cx("block", e.status === "Open" ? "text-ink-900" : "text-stone-500 line-through decoration-stone-300")}>{e.text}</span>
                <span className="block text-[11.5px] text-stone-500">
                  <span className={cx(e.severity === "Material" && e.status === "Open" && "font-semibold text-negative")}>{e.severity}</span> · {e.status} · {e.owner} · opened{" "}
                  {date(e.opened)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {n.valuation && (
        <section className="border-t border-stone-200 px-4 py-3 text-[12.5px]">
          <h4 className="text-[12px] font-semibold text-stone-500">Valuation</h4>
          <p className="mt-1 text-ink-900">
            {n.valuation.status}
            {n.valuation.method ? ` · ${n.valuation.method}` : ""}
          </p>
          {n.valuation.by && <p className="text-[11.5px] text-stone-500">Prepared by {n.valuation.by}</p>}
          {n.valuation.note && <p className="mt-1 text-[12px] text-stone-600">{n.valuation.note}</p>}
          <p className="mt-1 text-[11.5px] text-stone-500">Book value and fair value are kept apart; the fund&apos;s share follows ownership and the loan terms.</p>
        </section>
      )}

      <section className="border-t border-stone-200 px-4 py-3 text-[12.5px]">
        <h4 className="text-[12px] font-semibold text-stone-500">People</h4>
        {!n.people.length && <p className="mt-1 text-stone-500">Nobody assigned yet.</p>}
        <ul className="mt-1 space-y-0.5">
          {n.people.map((p) => (
            <li key={p.role + p.who}>
              <span className="text-stone-500">{p.role}: </span>
              <span className="text-ink-900">{p.who}</span>
            </li>
          ))}
        </ul>
        <Link href="/admin/communication?c=ch-fund-ops" className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-900 hover:underline">
          <Hash size={13} /> Discuss in #fund-ops
        </Link>
      </section>
    </aside>
  );
}
