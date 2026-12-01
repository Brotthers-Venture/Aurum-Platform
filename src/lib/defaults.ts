/**
 * Late payment of a capital call, partner by partner, in the order the LPA sets:
 *
 *   past due → Final Notice (the partner has the LPA's cure period, in business days) → cured by paying,
 *   or, once the cure deadline passes unpaid, Notice of Default (the original call notice attached as Exhibit A).
 *
 * The firm issues both notices as administrator. Neither changes the ledger: the amount stays receivable and due in
 * full. What is recorded here is which notice went out, when, by whom, and the cure deadline it set.
 */
import { useSyncExternalStore } from "react";
import type { CallRecord } from "@/lib/accounting/engine";
import type { Fund } from "@/lib/data";
import { date as fmt } from "@/lib/format";

export type Paragraph = { title: string; body: string };
export type NoticeStep = {
  date: string;
  issuedBy: string;
  issuedByTitle: string;
  issuedAt: string;
  /** partner-specific paragraphs inserted after the standard ones, e.g. an information request */
  extra?: Paragraph[];
};
export type DefaultRecord = {
  callId: string;
  investorId: string;
  final?: NoticeStep & { cureDeadline: string };
  notice?: NoticeStep;
};

/** Sample history: STX-Anchor Call No. 3, Lakeshore unpaid; the final notice went out on 9 Oct 2026. */
const SEED: DefaultRecord[] = [
  {
    callId: "stx-anchor-cc-3",
    investorId: "inv-lakeshore",
    final: {
      date: "2026-10-09",
      cureDeadline: "2026-10-16",
      issuedBy: "Luiza Andrade",
      issuedByTitle: "Head of Fund Services",
      issuedAt: "2026-10-09T15:00:00Z",
    },
  },
];

const KEY = "aurum-defaults-v1";
const keyOf = (callId: string, investorId: string) => `${callId}:${investorId}`;
type State = Record<string, DefaultRecord>;
const EMPTY: State = Object.fromEntries(SEED.map((r) => [keyOf(r.callId, r.investorId), r]));

let cache: State | null = null;
function load(): State {
  if (cache) return cache;
  if (typeof window === "undefined") return EMPTY;
  try {
    cache = { ...EMPTY, ...(JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as State) };
  } catch {
    cache = EMPTY;
  }
  return cache;
}
const listeners = new Set<() => void>();
function save(s: State) {
  cache = s;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      l();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

export function useDefaults(): State {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}
export const recordOf = (s: State, callId: string, investorId: string): DefaultRecord | undefined => s[keyOf(callId, investorId)];

export function issueFinal(callId: string, investorId: string, step: NoticeStep & { cureDeadline: string }) {
  const s = load();
  const k = keyOf(callId, investorId);
  save({ ...s, [k]: { ...(s[k] ?? { callId, investorId }), final: step } });
}
export function issueDefault(callId: string, investorId: string, step: NoticeStep) {
  const s = load();
  const k = keyOf(callId, investorId);
  save({ ...s, [k]: { ...(s[k] ?? { callId, investorId }), notice: step } });
}

/** The date `n` business days after `iso` (weekends skipped; holidays are not counted out). */
export function addBusinessDays(iso: string, n: number) {
  let t = Date.parse(`${iso}T12:00:00Z`);
  let left = n;
  while (left > 0) {
    t += 86_400_000;
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) left--;
  }
  return new Date(t).toISOString().slice(0, 10);
}

export type Stage =
  /** paid in full */
  | "paid"
  /** not yet due, or a draft */
  | "open"
  /** past due, no final notice yet */
  | "overdue"
  /** final notice sent, cure deadline not passed */
  | "cure"
  /** final notice sent, cure deadline passed, no notice of default yet */
  | "expired"
  /** notice of default sent */
  | "default";

type Alloc = CallRecord["allocations"][number];

export function stageOf(call: Pick<CallRecord, "dueDate" | "status">, a: Alloc, r: DefaultRecord | undefined, today: string): Stage {
  if (a.paid >= a.amount - 0.005) return "paid";
  if (call.status === "Draft" || today <= call.dueDate) return "open";
  if (r?.notice) return "default";
  if (r?.final) return today > r.final.cureDeadline ? "expired" : "cure";
  return "overdue";
}

export const STAGE_LABEL: Record<Stage, string> = {
  paid: "Paid",
  open: "Not yet due",
  overdue: "Past due",
  cure: "Final notice sent",
  expired: "Cure period expired",
  default: "In default",
};

/** Can this notice go out on this date? Each failed check says what to fix; nothing is issued while one fails. */
export function checksFor(kind: "final" | "default", f: Fund, call: Pick<CallRecord, "dueDate" | "status">, a: Alloc, r: DefaultRecord | undefined, date: string) {
  const out: { id: string; label: string; ok: boolean; detail: string }[] = [];
  out.push({
    id: "lpa",
    label: "LPA default terms",
    ok: !!f.lpa,
    detail: f.lpa
      ? `Calls §${f.lpa.callSection}, default §${f.lpa.defaultSection}, ${f.lpa.cureDays} business days to cure`
      : "The sections on calls and default, and the cure period, are not on file for this fund.",
  });
  out.push({
    id: "unpaid",
    label: "Amount outstanding",
    ok: a.paid < a.amount - 0.005,
    detail: a.paid < a.amount - 0.005 ? "Not paid in full" : "Paid in full: no notice is due",
  });
  if (kind === "final") {
    out.push({
      id: "due",
      label: "Past the due date",
      ok: call.status !== "Draft" && date > call.dueDate,
      detail: date > call.dueDate ? "The notice is dated after the due date" : "A final notice can only be dated after the due date",
    });
    out.push({
      id: "once",
      label: "No final notice yet",
      ok: !r?.final,
      detail: r?.final ? `A final notice went out on ${fmt(r.final.date)}` : "First final notice for this call",
    });
  } else {
    out.push({ id: "final", label: "Final notice sent", ok: !!r?.final, detail: r?.final ? `Sent ${fmt(r.final.date)}` : "A notice of default follows a final notice" });
    out.push({
      id: "cure",
      label: "Cure deadline passed",
      ok: !!r?.final && date > r.final.cureDeadline,
      detail: r?.final
        ? date > r.final.cureDeadline
          ? `The cure deadline was ${fmt(r.final.cureDeadline)}`
          : `The partner has until ${fmt(r.final.cureDeadline)} to cure`
        : "No cure deadline yet",
    });
    out.push({
      id: "once",
      label: "No notice of default yet",
      ok: !r?.notice,
      detail: r?.notice ? `A notice of default went out on ${fmt(r.notice.date)}` : "First notice of default",
    });
  }
  return out;
}
