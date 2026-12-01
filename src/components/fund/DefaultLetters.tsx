"use client";

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AurumLogo } from "@/components/brand/Logo";
import { useBrand } from "@/components/brand/BrandProvider";
import { SERIF } from "@/lib/brand";
import type { Notice } from "@/lib/capital-notice";
import type { Fund } from "@/lib/data";
import type { NoticeStep, Paragraph } from "@/lib/defaults";
import { amt, CallNotice, longDate } from "./CallNotice";

/** Everything both letters need about the partner's position, worked out from the call and the partner's record. */
export type LetterFacts = {
  notice: Notice;
  fund: Fund;
  called: number;
  received: number;
  outstanding: number;
  /** the letter's own date */
  date: string;
  cureDeadline: string;
  finalDate?: string;
  signer: { name: string; title: string };
  extra: Paragraph[];
};

/** True once the page's content is taller than the page: the letter then moves its closing to the next page. */
function useOverflow(deps: unknown[]) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    // measured with the closing on the page; once it has moved, keep it moved for this content

    if (el && !over && el.scrollHeight > el.clientHeight + 1) setOver(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return [ref, over] as const;
}

const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen"];
const spelled = (n: number) => `${words[n] ?? n} (${n})`;

function Missing({ children }: { children: ReactNode }) {
  return <span className="rounded-[2px] border border-dashed border-[#b4232c] px-1 text-[#b4232c]">{children}</span>;
}

/** One US Letter page on the administrator's letterhead. */
function Sheet({ page, pages, n, children, body }: { page: number; pages: number; n: Notice; children: ReactNode; body?: RefObject<HTMLDivElement | null> }) {
  const { brand } = useBrand();
  return (
    <article
      className="report-sheet cc-sheet relative mx-auto flex h-[11in] w-[8.5in] shrink-0 flex-col px-[0.8in] pb-[0.5in] pt-[0.5in] text-[10pt] leading-[1.32] text-[#1b2230] shadow-[0_1px_3px_rgba(0,0,0,0.12),0_8px_24px_rgba(0,0,0,0.08)]"
      style={{ fontFamily: SERIF[brand.fonts.serif].stack, background: "#fff", colorScheme: "light" }}
    >
      <div className="flex justify-end">
        <AurumLogo height={30} />
      </div>
      <div ref={body} className="flex min-h-0 flex-1 flex-col pb-2">
        {children}
      </div>
      <footer className="mt-auto border-t border-[#d9dde3] pt-3 text-center text-[8pt] leading-[1.5] text-[#5a6473]">
        <div>
          {n.admin.entity}, {n.admin.address}
        </div>
        <div>
          {n.admin.phone ? `Tel. ${n.admin.phone} · ` : ""}
          Email: {n.admin.email}
        </div>
        {n.lei && (
          <div>
            Fund LEI {n.lei} ({n.fundName}) · verify at gleif.org
          </div>
        )}
        <div className="absolute bottom-[0.5in] right-[0.8in]">
          Page {page} of {pages}
        </div>
      </footer>
    </article>
  );
}

function Addressee({ n, date }: { n: Notice; date: string }) {
  return (
    <>
      <div className="mt-2">{longDate(date)}</div>
      <div className="font-semibold">{n.investor.name}</div>
      <div className="mt-1 flex justify-between gap-8">
        <div>
          <div>Att: {n.investor.contact.toUpperCase()}</div>
          {n.investor.address?.length ? n.investor.address.map((l) => <div key={l}>{l}</div>) : <Missing>Mailing address not on file</Missing>}
        </div>
        <div className="whitespace-nowrap">Partner No.: {n.partnerNo}</div>
      </div>
    </>
  );
}

function Heading({ n, re, title }: { n: Notice; re: string; title: string }) {
  return (
    <>
      <div className="mt-4 text-center text-[13pt] font-semibold">{n.fundName}</div>
      <div className="mt-1 text-center">Re: {re}</div>
      <div className="mt-2 border-y border-[#1b2230] py-0.5 text-center font-semibold uppercase">{title}</div>
    </>
  );
}

function Facts({ rows }: { rows: [string, ReactNode, boolean?][] }) {
  return (
    <dl className="mt-2 grid grid-cols-[1.6in_1fr] pl-[0.12in] tabular-nums">
      {rows.map(([k, v, bold]) => (
        <div key={k} className="contents">
          <dt>{k}:</dt>
          <dd className={bold ? "font-semibold" : undefined}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({ no, title, children }: { no: number; title: string; children: ReactNode }) {
  return (
    <section className="mt-2">
      <h3 className="font-semibold">
        {no}. {title}
      </h3>
      <div className="text-justify">{children}</div>
    </section>
  );
}

function Wire({ n }: { n: Notice }) {
  const w = n.bank?.wire;
  const rows: [string, ReactNode][] = [
    ["Bank", n.bank?.institution ?? <Missing>Bank not on file</Missing>],
    ...(w
      ? ([
          ...(w.aba ? [["ABA/Routing", w.aba]] : []),
          ...(w.abaWire ? [["ABA/Wire", w.abaWire]] : []),
          ...(w.swift ? [["SWIFT code", `${w.swift} (for international wires)`]] : []),
          ["Account #", w.accountNumber],
        ] as [string, ReactNode][])
      : ([["Account #", <Missing key="m">Full account number not on file</Missing>]] as [string, ReactNode][])),
    ["Acct. name", n.fundName],
    ["Address", w?.beneficiaryAddress ?? <Missing>Beneficiary address not on file</Missing>],
    ["Reference", n.reference],
  ];
  return (
    <dl className="mt-2 grid grid-cols-[1.2in_1fr] pl-[0.12in] tabular-nums">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt>{k}:</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Signature({ n, date, signer }: { n: Notice; date: string; signer: { name: string; title: string } }) {
  return (
    <div className="mt-3">
      <div className="uppercase">{n.admin.entity}, as fund administrator</div>
      <div className="mt-7 flex max-w-[4.2in] items-end gap-3">
        <span>By:</span>
        <span className="flex-1 border-b border-[#1b2230]" />
        <span className="w-[1.1in] text-right tabular-nums text-[9.5pt]">{new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC" })}</span>
      </div>
      <div className="mt-1">Name: {signer.name}</div>
      <div>Title: {signer.title}</div>
    </div>
  );
}

const ccy = (n: Notice, v: number, bold?: boolean) => (bold ? <b>{`${n.currency} ${amt(v)}`}</b> : `${n.currency} ${amt(v)}`);
const plain = (n: Notice, v: number) => `${n.currency} ${amt(v)}`;
const callLabel = (n: Notice) => `Notice ${n.noticeNo}, dated ${longDate(n.date)}`;

function Reservation({ no, afterDeadline }: { no: number; afterDeadline?: boolean }) {
  return (
    <Section no={no} title="Reservation of Rights">
      This Notice does not waive, release or reduce the Partner&apos;s obligation to fund its Capital Commitment under the Agreement.
      {afterDeadline && " Any payment received after the Cure Deadline is without prejudice to the Partnership's rights arising from the default."} The Partnership and the General
      Partner reserve all rights and remedies under the Agreement and applicable law. Capitalized terms not defined in this Notice have the meanings given in the Agreement.
    </Section>
  );
}

/** Final Notice: the call is past due; the partner has the LPA's cure period to pay before any remedy. Two pages. */
export function FinalNoticeLetter({ x }: { x: LetterFacts }) {
  const n = x.notice;
  const lpa = x.fund.lpa;
  const sec = (s?: string) => (s ? `Section ${s}` : <Missing>section not on file</Missing>);
  const extraFrom = 2;
  const cureNo = extraFrom + x.extra.length;
  const [body, over] = useOverflow([x.extra, x.notice, x.date]);
  const extras = x.extra.map((p, i) => (
    <Section key={i} no={extraFrom + i} title={p.title}>
      {p.body}
    </Section>
  ));
  return (
    <>
      <Sheet page={1} pages={2} n={n} body={body}>
        <Addressee n={n} date={x.date} />
        <Heading n={n} re={`Notice ${n.noticeNo} - Capital Call dated ${longDate(n.date)}`} title="Final notice – failure to fund capital commitment" />
        <p className="mt-3 text-justify">
          Pursuant to {sec(lpa?.defaultSection)} of the Limited Partnership Agreement of {n.fundName} (the &quot;Agreement&quot; and the &quot;Partnership&quot;), the Partnership
          hereby gives notice to {n.investor.name} (the &quot;Partner&quot;) that the Partner has failed to fund the following Capital Contribution:
        </p>
        <Facts
          rows={[
            ["Capital Call", callLabel(n)],
            ["Called Amount", ccy(n, x.called)],
            ["Due Date", longDate(n.due)],
            ["Amount Received", ccy(n, x.received)],
            ["Amount Outstanding", ccy(n, x.outstanding), true],
            ["Cure Deadline", longDate(x.cureDeadline), true],
          ]}
        />
        <Section no={1} title="Default">
          The Capital Call was issued under {sec(lpa?.callSection)} of the Agreement with {lpa ? spelled(lpa.noticeDays) : "the required"} Business Days&apos; notice before the Due
          Date. As of the date of this Notice, the Partnership has{" "}
          {x.received > 0 ? `received ${plain(n, x.received)} and not the balance` : "not received the Called Amount or any portion of it"}.
          {lpa?.fundingSection &&
            ` Under ${lpa.fundingSection} of the Agreement, the Partner is required to fund in immediately available funds without setoff, counterclaim or deduction.`}{" "}
          The Partner is therefore in default under {sec(lpa?.defaultSection)} of the Agreement.
        </Section>
        {!over && extras}
      </Sheet>
      <Sheet page={2} pages={2} n={n}>
        <div className="mt-4" />
        {over && extras}
        <Section no={cureNo} title="Cure Period and Payment">
          In accordance with {sec(lpa?.defaultSection)}, the Partner is entitled to {lpa ? spelled(lpa.cureDays) : <Missing>cure period not on file</Missing>} Business Days&apos;
          notice before any remedy is applied. The Partner may cure the default by remitting the Amount Outstanding in full on or before the Cure Deadline to:
        </Section>
        <Wire n={n} />
        <p className="mt-3">If funds have already been sent, please provide the wire confirmation (Fed reference or MT103) so receipt can be reconciled.</p>
        <Reservation no={cureNo + 1} />
        <Signature n={n} date={x.date} signer={x.signer} />
      </Sheet>
    </>
  );
}

/** Notice of Default: the cure deadline passed unpaid. Page 1 the notice, page 2 the original call marked unpaid. */
export function DefaultNoticeLetter({ x }: { x: LetterFacts }) {
  const n = x.notice;
  const lpa = x.fund.lpa;
  const sec = (s?: string) => (s ? `Section ${s}` : <Missing>section not on file</Missing>);
  const finalOn = x.finalDate ? longDate(x.finalDate) : "";
  const base = 4;
  // with partner-specific paragraphs the letter runs to a second page; Exhibit A is numbered on its own, as attached
  const [body, over] = useOverflow([x.extra, x.notice, x.date]);
  const split = x.extra.length > 0 || over;
  const closing = (
    <>
      <Reservation no={base + x.extra.length} afterDeadline />
      <Signature n={n} date={x.date} signer={x.signer} />
    </>
  );
  return (
    <>
      <Sheet page={1} pages={split ? 2 : 1} n={n} body={body}>
        <Addressee n={n} date={x.date} />
        <Heading n={n} re={`Notice ${n.noticeNo} - Capital Call dated ${longDate(n.date)}; Final Notice dated ${finalOn}`} title="Notice of default – cure period expired" />
        <p className="mt-3 text-justify">
          Pursuant to {sec(lpa?.defaultSection)} of the Limited Partnership Agreement of {n.fundName} (the &quot;Agreement&quot; and the &quot;Partnership&quot;), the Partnership
          hereby gives notice to {n.investor.name} (the &quot;Partner&quot;) that the Partner did not cure its failure to fund the Capital Contribution set out below on or before
          the Cure Deadline stated in the Final Notice dated {finalOn} (the &quot;Final Notice&quot;).
        </p>
        <Facts
          rows={[
            ["Capital Call", callLabel(n)],
            ["Called Amount", ccy(n, x.called)],
            ["Due Date", longDate(n.due)],
            ["Cure Deadline", longDate(x.cureDeadline)],
            ["Amount Received", ccy(n, x.received)],
            ["Amount Outstanding", ccy(n, x.outstanding), true],
            ["Status", "IN DEFAULT – NOT CURED", true],
          ]}
        />
        <Section no={1} title="Expiration of Cure Period">
          The Final Notice gave the Partner the {lpa ? spelled(lpa.cureDays) : "required"} Business Days&apos; notice required by {sec(lpa?.defaultSection)} of the Agreement. The
          Cure Deadline of {longDate(x.cureDeadline)} has passed without receipt of the Amount Outstanding{x.received > 0 ? "" : " or any portion of it"}. The Partner&apos;s
          default under {sec(lpa?.defaultSection)} of the Agreement has not been cured and is continuing.
        </Section>
        <Section no={2} title="Remedies">
          The General Partner may apply the remedies available under the Agreement and applicable law. Any election of remedies will be communicated to the Partner separately.
        </Section>
        <Section no={3} title="Record of Unfunded Capital Call">
          A copy of Notice {n.noticeNo} is attached as Exhibit A, marked to record that it was not funded. The marking is for record purposes only and does not cancel, withdraw,
          waive or reduce the Called Amount, which remains due and payable in full.
        </Section>
        {!split && closing}
      </Sheet>
      {split && (
        <Sheet page={2} pages={2} n={n}>
          <div className="mt-4" />
          {x.extra.map((p, i) => (
            <Section key={i} no={base + i} title={p.title}>
              {p.body}
            </Section>
          ))}
          {closing}
        </Sheet>
      )}
      <CallNotice n={n} exhibit="EXHIBIT A" stamp={{ line: "Unpaid – In default", sub: `Cure period expired ${longDate(x.cureDeadline)}` }} />
    </>
  );
}

export const signerOf = (s: Pick<NoticeStep, "issuedBy" | "issuedByTitle">) => ({ name: s.issuedBy, title: s.issuedByTitle });
