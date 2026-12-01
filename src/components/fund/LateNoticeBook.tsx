"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Plus, Printer, Trash2, X } from "lucide-react";
import { useBrand } from "@/components/brand/BrandProvider";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { buildNotices } from "@/lib/capital-notice";
import { capitalCalls, fundById } from "@/lib/data";
import { useBooks } from "@/lib/economics";
import { TODAY } from "@/lib/accounting/engine";
import { addBusinessDays, checksFor, issueDefault, issueFinal, recordOf, useDefaults, type Paragraph } from "@/lib/defaults";
import { DefaultNoticeLetter, FinalNoticeLetter, signerOf, type LetterFacts } from "./DefaultLetters";
import { longDate } from "./CallNotice";

export type LateKind = "final" | "default";
const TITLE: Record<LateKind, string> = { final: "Final notice", default: "Notice of default" };

/**
 * Prepare, issue and reprint the late-payment letters for one partner on one call. Before issue: the letter date,
 * any partner-specific paragraphs, and the checks that must pass. After issue: the letter exactly as it went out.
 */
export function LateNoticeBook({ callId, kind, investorId }: { callId: string; kind: LateKind; investorId: string }) {
  const { brand } = useBrand();
  const { member } = usePreviewRole();
  const stored = capitalCalls.find((c) => c.id === callId);
  const books = useBooks(stored?.fundId ?? "");
  const defaults = useDefaults();
  const call = stored && books.calls.find((c) => c.id === callId);
  const f = call && fundById(call.fundId);
  const a = call?.allocations.find((x) => x.investorId === investorId);
  const [date, setDate] = useState(TODAY);
  const [extra, setExtra] = useState<Paragraph[]>([]);
  if (!call || !f || !a) return <div className="p-10 text-[14px]">There is no such partner on this capital call.</div>;

  const notice = buildNotices(f, call, brand).find((n) => n.investor.id === investorId)!;
  const r = recordOf(defaults, callId, investorId);
  const issued = kind === "final" ? r?.final : r?.notice;
  const letterDate = issued?.date ?? date;
  const cureDeadline =
    kind === "final" ? (issued && r?.final ? r.final.cureDeadline : f.lpa ? addBusinessDays(letterDate, f.lpa.cureDays) : letterDate) : (r?.final?.cureDeadline ?? "");
  const checks = checksFor(kind, f, call, a, r, letterDate);
  const blocked = checks.filter((c) => !c.ok);
  const facts: LetterFacts = {
    notice,
    fund: f,
    called: a.amount,
    received: a.paid,
    outstanding: Math.round((a.amount - a.paid) * 100) / 100,
    date: letterDate,
    cureDeadline,
    finalDate: r?.final?.date,
    signer: issued ? signerOf(issued) : { name: member.name, title: member.title },
    extra: issued ? (issued.extra ?? []) : extra.filter((p) => p.title.trim() && p.body.trim()),
  };
  const issue = () => {
    const step = { date, issuedBy: member.name, issuedByTitle: member.title, issuedAt: new Date().toISOString(), extra: facts.extra };
    if (kind === "final") issueFinal(callId, investorId, { ...step, cureDeadline });
    else issueDefault(callId, investorId, step);
  };

  return (
    <div className="print-root cc-book min-h-screen bg-[#E9E6E0] pb-16">
      <div className="print-chrome sticky top-0 z-20 border-b border-black/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-3 px-6 py-3 text-[13px]">
          <Link href={`/admin/fund/capital-calls/${call.id}`} className="flex items-center gap-1.5 font-semibold text-[var(--tenant-ink)] hover:underline">
            <ArrowLeft size={14} /> Capital Call No. {call.number}
          </Link>
          <span className="h-5 w-px bg-black/10" />
          <span className="text-[#6B6458]">
            {TITLE[kind]} · {notice.investor.name}
          </span>
          <button
            onClick={() => window.print()}
            className="ml-auto flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--tenant-ink)] px-3 text-[12.5px] font-semibold text-white hover:opacity-90"
          >
            <Printer size={14} /> Save as PDF
          </button>
        </div>
      </div>

      <section className="print-chrome mx-auto mt-6 max-w-[1180px] px-6">
        <div className="rounded-[8px] border border-black/10 bg-white p-5 text-[13px] text-[#3d4652]">
          {issued ? (
            <p>
              <span className="font-semibold text-[var(--tenant-ink)]">
                {TITLE[kind]} issued {longDate(issued.date)} by {issued.issuedBy}.
              </span>{" "}
              {kind === "final" && `The partner has until ${longDate(cureDeadline)} to cure. `}
              This is the letter as it went out.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11.5px] text-[#6B6458]">Letter date</span>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 rounded-[6px] border border-black/15 bg-white px-2 text-[12.5px]" />
                </label>
                {kind === "final" && f.lpa && (
                  <span className="pb-1.5">
                    Cure deadline <b className="text-[var(--tenant-ink)]">{longDate(cureDeadline)}</b> · {f.lpa.cureDays} business days under §{f.lpa.defaultSection}
                  </span>
                )}
                <button
                  onClick={issue}
                  disabled={blocked.length > 0}
                  className="ml-auto h-8 rounded-[6px] bg-[var(--tenant-ink)] px-3 text-[12.5px] font-semibold text-white hover:opacity-90 disabled:opacity-40"
                >
                  Record as issued
                </button>
              </div>
              <ul className="mt-4 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {checks.map((c) => (
                  <li key={c.id} className="flex items-start gap-2">
                    {c.ok ? <Check size={15} className="mt-0.5 shrink-0 text-[#126e35]" aria-hidden /> : <X size={15} className="mt-0.5 shrink-0 text-[#b4232c]" aria-hidden />}
                    <span>
                      <span className="font-semibold text-[var(--tenant-ink)]">{c.label}:</span> {c.detail}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 border-t border-black/10 pt-4">
                <div className="text-[12.5px] font-semibold text-[var(--tenant-ink)]">Paragraphs for this partner</div>
                <p className="text-[12px] text-[#6B6458]">
                  Optional. Inserted after the standard paragraphs, e.g. an information request about the partner&apos;s source of funds. Have counsel review the wording.
                </p>
                {extra.map((p, i) => (
                  <div key={i} className="mt-2 grid gap-2 sm:grid-cols-[220px_minmax(0,1fr)_32px]">
                    <input
                      aria-label="Paragraph heading"
                      value={p.title}
                      onChange={(e) => setExtra(extra.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                      placeholder="Heading, e.g. Information Request"
                      className="h-8 rounded-[6px] border border-black/15 bg-white px-2 text-[12.5px]"
                    />
                    <textarea
                      aria-label="Paragraph text"
                      value={p.body}
                      rows={3}
                      maxLength={1200}
                      onChange={(e) => setExtra(extra.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))}
                      className="rounded-[6px] border border-black/15 bg-white px-2 py-1.5 text-[12.5px]"
                    />
                    <button
                      aria-label="Remove paragraph"
                      onClick={() => setExtra(extra.filter((_, j) => j !== i))}
                      className="flex h-8 items-center justify-center rounded-[6px] text-[#6B6458] hover:bg-black/5"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => setExtra([...extra, { title: "", body: "" }])}
                  disabled={extra.length >= 2}
                  className="mt-2 flex h-8 items-center gap-1.5 rounded-[6px] border border-black/15 px-2.5 text-[12.5px] font-semibold text-[var(--tenant-ink)] hover:bg-black/5 disabled:opacity-40"
                >
                  <Plus size={13} /> Add a paragraph
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      <div className="print-pages mt-6 flex flex-col items-center gap-6 px-4">{kind === "final" ? <FinalNoticeLetter x={facts} /> : <DefaultNoticeLetter x={facts} />}</div>
    </div>
  );
}
