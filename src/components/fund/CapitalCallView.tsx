"use client";

import Link from "next/link";
import { ArrowLeft, BellRing, Check, Download, Landmark } from "lucide-react";
import { Button, ButtonLink, PageHeader, Panel, Progress, Stat, StatRow, Status } from "@/components/ui";
import { Tabs } from "@/components/Tabs";
import { JournalTable } from "@/components/fund/JournalTable";
import { SecondReview } from "@/components/spine/SecondReview";
import { TODAY } from "@/lib/accounting/engine";
import { bankAccounts, capitalCalls, fundById, investorById } from "@/lib/data";
import { useBooks } from "@/lib/economics";
import { recordOf, stageOf, STAGE_LABEL, useDefaults, type DefaultRecord, type Stage } from "@/lib/defaults";
import { date, money, pct } from "@/lib/format";

/** One capital call, with the fund's share classes applied to its management fee. */
export function CapitalCallView({ id }: { id: string }) {
  const fundId = capitalCalls.find((c) => c.id === id)!.fundId;
  const books = useBooks(fundId);
  const call = books.calls.find((c) => c.id === id)!;
  const f = fundById(call.fundId)!;
  const m = (v: number) => money(v, f.currency);
  const bank = bankAccounts.find((b) => b.fundId === f.id);
  const entries = books.journal.filter((je) => je.ref === call.id);
  const commitments = new Map(books.partners.map((p) => [p.investorId, p.commitment]));
  const paidCount = call.allocations.filter((a) => a.paid > 0).length;
  const overdueFlag = call.dueDate < TODAY;
  const classed = call.allocations.some((a) => a.fee !== undefined);
  // partners behind on this call, and where each stands: past due, final notice, in default
  const defaults = useDefaults();
  const late = call.allocations.some((a) => !["paid", "open"].includes(stageOf(call, a, recordOf(defaults, call.id, a.investorId), TODAY)));

  const approvals = [
    ["Prepared", "L. Andrade · Fund Services", call.noticeDate, true],
    ["Reviewed", "R. Mendes · Fund Accounting", call.noticeDate, call.status !== "Draft"],
    ["Approved", `${f.gp}`, call.noticeDate, call.status !== "Draft"],
    ["Notices published", `${call.allocations.length} investor portals · email`, call.noticeDate, call.status !== "Draft"],
  ] as const;

  const allocation = (
    <Panel flush>
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Limited partner</th>
              <th className="r">Commitment</th>
              <th className="r">Share</th>
              {classed && <th>Class</th>}
              {classed && <th className="r">Of which fee</th>}
              <th className="r">Called</th>
              <th className="r">Received</th>
              <th>Received on</th>
              <th>Bank match</th>
              <th>Status</th>
              {late && <th>Late payment</th>}
            </tr>
          </thead>
          <tbody>
            {call.allocations.map((a) => {
              const commit = commitments.get(a.investorId) ?? 0;
              const total = call.allocations.reduce((s, x) => s + (commitments.get(x.investorId) ?? 0), 0);
              const paid = a.paid > 0;
              return (
                <tr key={a.investorId}>
                  <td className="font-semibold">{investorById(a.investorId)?.name}</td>
                  <td className="num r">{m(commit)}</td>
                  <td className="num r text-stone-600">{pct(commit / total, 2)}</td>
                  {classed && (
                    <td className="whitespace-nowrap text-stone-600">
                      {a.cls?.name}
                      {a.cls?.feeDiscount ? <span className="text-stone-500"> · {+(a.cls.feeDiscount * 100).toFixed(2)}% off</span> : null}
                    </td>
                  )}
                  {classed && <td className="num r text-stone-600">{money(a.fee ?? 0, f.currency, { decimals: 2 })}</td>}
                  <td className="num r">{money(a.amount, f.currency, { decimals: 2 })}</td>
                  <td className="num r">{paid ? money(a.paid, f.currency, { decimals: 2 }) : "—"}</td>
                  <td className="num text-stone-600">{a.paidDate ? date(a.paidDate) : "—"}</td>
                  <td className="whitespace-nowrap text-[12px] text-stone-500">{paid ? (bank ? `Statement ••${bank.mask}` : "Received") : "—"}</td>
                  <td>
                    <Status value={call.status === "Draft" ? "Draft" : paid ? "Funded" : overdueFlag ? "Overdue" : "Outstanding"} />
                  </td>
                  {late && (
                    <td>
                      <LateCell
                        callId={call.id}
                        investorId={a.investorId}
                        stage={stageOf(call, a, recordOf(defaults, call.id, a.investorId), TODAY)}
                        r={recordOf(defaults, call.id, a.investorId)}
                      />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td>Total · {call.allocations.length} partners</td>
              <td className="num r">{m(call.allocations.reduce((s, x) => s + (commitments.get(x.investorId) ?? 0), 0))}</td>
              <td className="num r">100.00%</td>
              {classed && <td />}
              {classed && <td className="num r">{money(call.fees, f.currency, { decimals: 2 })}</td>}
              <td className="num r">{money(call.amount, f.currency, { decimals: 2 })}</td>
              <td className="num r">{money(call.received, f.currency, { decimals: 2 })}</td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );

  return (
    <div className="space-y-6">
      <Link href="/admin/fund/capital-calls" className="inline-flex items-center gap-1.5 text-[12px] font-medium text-stone-500 hover:text-ink-900">
        <ArrowLeft size={14} strokeWidth={1.8} /> Capital calls
      </Link>
      <PageHeader
        eyebrow={f.name}
        title={
          <span className="flex items-center gap-3">
            Capital Call No. {call.number} <Status value={call.status} />
          </span>
        }
        description={call.purpose}
        actions={
          <>
            <ButtonLink variant="secondary" href={`/notices/${call.id}`}>
              <Download size={14} strokeWidth={1.8} /> Notices (PDF)
            </ButtonLink>
            {call.status === "Partially funded" || call.status === "Issued" ? (
              <Button>
                <BellRing size={14} strokeWidth={1.8} /> Remind outstanding
              </Button>
            ) : null}
          </>
        }
      />
      <StatRow cols={4}>
        <Stat label="Call amount" value={m(call.amount)} sub={`${pct(call.amount / books.partners.reduce((s, p) => s + p.commitment, 0))} of commitments`} />
        <Stat label="Received" value={m(call.received)} sub={`${paidCount} of ${call.allocations.length} partners`} />
        <Stat label="Outstanding" value={m(call.amount - call.received)} />
        <Stat label="Due date" value={date(call.dueDate)} sub={`Notice ${date(call.noticeDate)}`} />
      </StatRow>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <Tabs
            tabs={[
              { id: "alloc", label: "Partner allocation", count: call.allocations.length, content: allocation },
              {
                id: "je",
                label: "Journal entries",
                count: entries.length,
                content: (
                  <Panel flush>
                    {entries.length ? (
                      <JournalTable entries={entries} currency={f.currency} />
                    ) : (
                      <p className="px-5 py-10 text-center text-[13px] text-stone-500">Entries post when the call is issued.</p>
                    )}
                  </Panel>
                ),
              },
            ]}
          />
        </div>
        <aside className="space-y-4">
          <Panel title="Use of proceeds">
            <dl className="space-y-2 text-[13px]">
              {call.investments.map((i) => (
                <div key={i.name} className="flex justify-between gap-4">
                  <dt className="text-stone-600">{i.name}</dt>
                  <dd className="num font-medium">{m(i.amount)}</dd>
                </div>
              ))}
              {call.fees > 0 && (
                <div className="flex justify-between gap-4">
                  <dt className="text-stone-600">
                    Management fee
                    {call.headlineFees !== undefined && <span className="block text-[11.5px] text-stone-500">{m(call.headlineFees)} at headline, less class discounts</span>}
                  </dt>
                  <dd className="num font-medium">{m(call.fees)}</dd>
                </div>
              )}
              {call.expenses + call.organizational > 0 && (
                <div className="flex justify-between">
                  <dt className="text-stone-600">{call.organizational ? "Organizational expenses" : "Fund expenses"}</dt>
                  <dd className="num font-medium">{m(call.expenses + call.organizational)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-stone-200 pt-2 font-semibold">
                <dt>Total</dt>
                <dd className="num">{m(call.amount)}</dd>
              </div>
            </dl>
          </Panel>
          <Panel title="Collection">
            <Progress value={call.received / call.amount} />
            <div className="num mt-2 text-[12px] text-stone-500">{pct(call.received / call.amount, 0)} received</div>
            <div className="mt-4 flex gap-3 border-t border-stone-100 pt-4 text-[12px] text-stone-600">
              <Landmark size={15} strokeWidth={1.6} className="mt-px shrink-0" />
              <span>Receipts are matched from {bank?.institution} statements. With Plaid connected, incoming wires match automatically by amount, sender and reference.</span>
            </div>
          </Panel>
          <Panel title="Approval trail">
            <ol className="space-y-3">
              {approvals.map(([step, who, when, done]) => (
                <li key={step} className="flex gap-3 text-[13px]">
                  <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${done ? "bg-ink-900 text-white" : "border border-stone-300"}`}>
                    {done && <Check size={10} strokeWidth={3} />}
                  </span>
                  <span>
                    <span className="block font-semibold">{step}</span>
                    <span className="block text-[12px] text-stone-500">
                      {who}
                      {done ? ` · ${date(when)}` : " · pending"}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
            <SecondReview refTo={{ kind: "call", id: call.id }} />
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function LateCell({ callId, investorId, stage, r }: { callId: string; investorId: string; stage: Stage; r?: DefaultRecord }) {
  if (stage === "paid" || stage === "open") return <span className="text-stone-400">—</span>;
  const href = (k: "final" | "default") => `/notices/${callId}/${k}/${investorId}`;
  const link = "font-semibold text-ink-900 underline-offset-4 hover:underline";
  return (
    <div className="min-w-[200px] text-[12px] leading-snug">
      <div className={stage === "default" || stage === "expired" ? "font-semibold text-[#b4232c]" : "font-semibold text-ink-900"}>{STAGE_LABEL[stage]}</div>
      {stage === "overdue" && (
        <Link href={href("final")} className={link}>
          Prepare final notice
        </Link>
      )}
      {stage === "cure" && r?.final && (
        <div className="text-stone-500">
          {date(r.final.date)} · cure by {date(r.final.cureDeadline)} ·{" "}
          <Link href={href("final")} className={link}>
            View
          </Link>
        </div>
      )}
      {stage === "expired" && r?.final && (
        <div className="text-stone-500">
          Deadline {date(r.final.cureDeadline)} ·{" "}
          <Link href={href("default")} className={link}>
            Prepare notice of default
          </Link>
        </div>
      )}
      {stage === "default" && r?.notice && (
        <div className="text-stone-500">
          Since {date(r.notice.date)} ·{" "}
          <Link href={href("final")} className={link}>
            Final notice
          </Link>{" "}
          ·{" "}
          <Link href={href("default")} className={link}>
            Notice of default
          </Link>
        </div>
      )}
    </div>
  );
}
