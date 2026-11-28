"use client";

import { useState } from "react";
import Link from "next/link";
import { Hash } from "lucide-react";
import { cx } from "@/components/ui";
import { fundById } from "@/lib/data";
import { money, moneyShort, date } from "@/lib/format";
import { accountsState, blockers, companies, ledgerNav, nodeById, PERIOD, progress, STRUCTURE, type ItemStatus, type Node } from "@/lib/nav-admin";

const fund = fundById(PERIOD.fundId)!;
const ccy = fund.currency;
const LAST_NAV_DATE = "2026-06-30";
const lastNav = ledgerNav(fund.id, LAST_NAV_DATE);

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
  const [view, setView] = useState<"map" | "list">("map");
  const [sel, setSel] = useState("lt-norte");
  const p = progress();
  const blocking = companies.filter((c) => blockers(c).length);
  const node = nodeById(sel) ?? STRUCTURE[0];

  return (
    <div className="space-y-5">
      {/* header: vehicle, period, classification in words */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <div className="text-[12px] text-stone-500">NAV administration · {PERIOD.frequency}</div>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.015em] text-ink-900">{fund.shortName}</h1>
          <p className="mt-1 text-[13px] text-stone-600">
            {PERIOD.label} · valuation date {date(PERIOD.valuationDate)} · approval due {date(PERIOD.approvalDeadline)} · publication {date(PERIOD.publication)}
          </p>
        </div>
        <div className="text-right">
          <div className="inline-flex items-center rounded-full border border-stone-300 px-2.5 py-1 text-[12px] font-semibold text-ink-900">
            Preliminary NAV not calculated — {blocking.length} {blocking.length === 1 ? "company blocks" : "companies block"} it
          </div>
          <div className="mt-2 text-[12.5px] text-stone-500">
            Ledger NAV at {date(LAST_NAV_DATE)} <span className="num font-semibold text-ink-900">{money(lastNav, ccy)}</span>
          </div>
        </div>
      </div>

      <p className="rounded-[6px] border border-dashed border-stone-300 px-3 py-2 text-[12px] text-stone-600">
        Prototype for review. The vehicle, its currency, the ledger NAV and each company&apos;s cost come from the platform&apos;s records. Ownership, documents, exceptions and
        valuation statuses are demo data until the entity registry is in the database.
      </p>

      {/* progress strip: each step of the period */}
      <ol className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
        {[
          { label: "Documents received", value: `${p.received} of ${p.items}`, done: p.received / p.items, bad: false },
          { label: "Accounts approved", value: `${p.accountsApproved} of ${p.companies}`, done: p.accountsApproved / p.companies, bad: false },
          { label: "Exceptions open", value: String(p.open), done: p.open ? 1 : 0, bad: p.open > 0 },
          { label: "Valuations approved", value: `${p.valued} of ${p.companies}`, done: p.valued / p.companies, bad: false },
          { label: "NAV approval", value: "Not started", done: 0, bad: false },
        ].map((s) => (
          <li key={s.label}>
            <span className="block h-1 overflow-hidden rounded-full bg-stone-100">
              <span className={cx("block h-full rounded-full", s.bad ? "bg-negative" : "bg-[var(--color-up)]")} style={{ width: `${Math.round(s.done * 100)}%` }} />
            </span>
            <span className="mt-1.5 block text-[12px] text-stone-500">{s.label}</span>
            <span className={cx("num block text-[14px] font-semibold", s.bad ? "text-negative" : "text-ink-900")}>{s.value}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[15px] font-semibold text-ink-900">Structure</h2>
        <span className="text-[12px] text-stone-500">Red outline: the company stops the NAV from becoming official.</span>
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
              <StructureMap sel={sel} onSel={setSel} />
              {/* phones get the list: the map needs width to be readable */}
              <div className="md:hidden">
                <StructureList sel={sel} onSel={setSel} />
              </div>
            </>
          ) : (
            <StructureList sel={sel} onSel={setSel} />
          )}
        </div>
        <CompanyPanel n={node} />
      </div>
    </div>
  );
}

function StructureMap({ sel, onSel }: { sel: string; onSel: (id: string) => void }) {
  const kids = companies;
  const W = kids.length * (NW + GAP) - GAP + 8;
  const fx = W / 2 - NW / 2;
  const rowY = 200;
  const H = rowY + NH + 8;
  const fundNode = STRUCTURE[0];
  return (
    <div className="overflow-x-auto rounded-[10px] border border-stone-200 p-3 max-md:hidden">
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block h-auto w-full" style={{ minWidth: 820 }} role="img" aria-label="Ownership structure of the vehicle">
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
                {c.pct}%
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
            {fundById(PERIOD.fundId)!.shortName}
          </text>
          <text x={fx + 14} y={46} fontSize={11.5} fill="var(--d-text-2)">
            FIP · CVM 175 · {fundById(PERIOD.fundId)!.currency}
          </text>
          <text x={fx + 14} y={66} fontSize={11.5} fill="var(--d-text-2)">
            Ledger NAV {money(lastNav, ccy)}
          </text>
          <text x={fx + 14} y={84} fontSize={11.5} fill="var(--d-text-3)">
            at {date(LAST_NAV_DATE)}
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
                stroke={b.length ? "var(--d-neg, #c0392b)" : on ? "var(--tenant-accent)" : "var(--d-line-strong)"}
                strokeWidth={on || b.length ? 2 : 1}
              />
              <text x={x + 12} y={rowY + 22} fontSize={12} fontWeight={600} fill="var(--d-text)">
                {c.name.length > 30 ? c.name.slice(0, 29) + "…" : c.name}
              </text>
              <text x={x + 12} y={rowY + 40} fontSize={11} fill="var(--d-text-2)">
                Cost {moneyShort(c.cost ?? 0, ccy)}
                {c.loan ? ` + loan ${moneyShort(c.loan, ccy)}` : ""}
              </text>
              <text x={x + 12} y={rowY + 56} fontSize={11} fill="var(--d-text-3)">
                {c.metric}
              </text>
              <text x={x + 12} y={rowY + 76} fontSize={11} fill={acc === "Approved" ? "var(--color-up)" : acc === "Late or missing" ? "var(--d-neg, #c0392b)" : "var(--d-text-2)"}>
                Accounts: {acc}
              </text>
              <text x={x + 12} y={rowY + 92} fontSize={11} fill={c.valuation?.status === "Approved" ? "var(--color-up)" : "var(--d-text-2)"}>
                Valuation: {c.valuation?.status}
              </text>
              {b.length > 0 && (
                <text x={x + 12} y={rowY + 108} fontSize={11} fontWeight={600} fill="var(--d-neg, #c0392b)">
                  Blocks NAV · {b[0]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function StructureList({ sel, onSel }: { sel: string; onSel: (id: string) => void }) {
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
                <td className="num px-2 py-2.5 text-right">{c.pct}%</td>
                <td className="num px-2 py-2.5 text-right">{money((c.cost ?? 0) + (c.loan ?? 0), ccy)}</td>
                <td className="px-2 py-2.5">{accountsState(c)}</td>
                <td className="px-2 py-2.5">{c.valuation?.status}</td>
                <td className={cx("px-4 py-2.5", b.length ? "font-semibold text-negative" : "text-stone-500")}>{b.length ? b.join(" · ") : "No"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CompanyPanel({ n }: { n: Node }) {
  const b = blockers(n);
  return (
    <aside className="h-fit rounded-[10px] border border-stone-200" aria-label={n.name}>
      <div className="border-b border-stone-200 px-4 py-3">
        <h3 className="text-[14px] font-semibold text-ink-900">{n.name}</h3>
        <p className="mt-0.5 text-[12px] text-stone-500">{n.kind === "fund" ? `Fund-level items · ${PERIOD.label}` : `${n.pct}% · ${n.instrument} · ${PERIOD.label}`}</p>
        {b.length > 0 && <p className="mt-2 text-[12px] font-semibold text-negative">Stops the NAV: {b.join(" · ")}</p>}
      </div>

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
