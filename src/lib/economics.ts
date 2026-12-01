"use client";

/**
 * Fund economics as numbered versions. Version 1 is what the vehicle was set up with. Every later version is a
 * proposed change that names a reason and, for each term it changes, the clause or amendment behind it. It applies
 * only after two decisions: an approver at the firm who did not prepare it, then the GP principal.
 *
 * Kept in this browser until the database is connected, like the PMO plans and the reporting closes.
 */
import { useSyncExternalStore } from "react";
import { capitalAccounts, funds, fundById, type Fund } from "@/lib/data";
import { buildBooks, TODAY, type Books, type CallRecord } from "@/lib/accounting/engine";
import type { PricingTimeline } from "@/lib/accounting/classes";

/**
 * A class of interests. Classes differ in what partners pay: a discount on the headline management fee and their
 * own carry rate. Who qualifies is written as the LPA or the side letter states it.
 */
export type ShareClass = {
  id: string;
  name: string;
  /** who qualifies, as written in the LPA or side letter, e.g. "First close, commitments of $10M or more" */
  eligibility: string;
  /** fraction off the headline management fee rate: 0.25 = a quarter off */
  feeDiscount: number;
  /** this class's carried interest rate */
  carryRate: number;
};

export type Terms = Pick<Fund, "managementFee" | "carry" | "hurdle" | "term" | "hurdleRate" | "carryRate"> & {
  /** classes of interests; the first is the standard class */
  classes?: ShareClass[];
  /** partner (investor id) → class id; partners not listed are in the standard class */
  classOf?: Record<string, string>;
};
export type TermKey = Exclude<keyof Terms, "classes" | "classOf">;
export type ChangeKey = TermKey | "classes" | "classOf";

export const TERM_FIELDS: { key: TermKey; label: string; kind: "text" | "rate"; hint: string }[] = [
  { key: "managementFee", label: "Management fee", kind: "text", hint: "Rate and basis, e.g. 1.75% on commitments, then on invested capital" },
  { key: "carry", label: "Carried interest", kind: "text", hint: "As stated in the LPA, e.g. 20%" },
  { key: "hurdle", label: "Hurdle", kind: "text", hint: "e.g. 8% preferred return, compounding annually" },
  { key: "term", label: "Fund term", kind: "text", hint: "e.g. 10 years + 2 × 1-year extensions" },
  { key: "hurdleRate", label: "Hurdle rate used in the waterfall", kind: "rate", hint: "Percent per year" },
  { key: "carryRate", label: "Carry rate used in the waterfall", kind: "rate", hint: "Percent of profits" },
];

export type Change = { key: ChangeKey; from: string | number; to: string | number; source: string };

export const CHANGE_LABEL = (k: ChangeKey) => (k === "classes" ? "Share classes" : k === "classOf" ? "Partners' classes" : TERM_FIELDS.find((t) => t.key === k)!.label);

/** The standard class: headline fee, headline carry. Every fund has it, whether or not it has other classes. */
export const standardClass = (t: Pick<Terms, "carryRate">): ShareClass => ({
  id: "A",
  name: "Class A",
  eligibility: "All partners not in another class",
  feeDiscount: 0,
  carryRate: t.carryRate,
});
export const classesOf = (t: Terms): ShareClass[] => (t.classes?.length ? t.classes : [standardClass(t)]);
export const classFor = (t: Terms, investorId: string): ShareClass => {
  const cs = classesOf(t);
  return cs.find((c) => c.id === t.classOf?.[investorId]) ?? cs[0];
};

/** The headline management fee rate, read from the fee as written ("1.75% on commitments" → 0.0175); null if none is stated. */
export function headlineFeeRate(t: Pick<Terms, "managementFee">): number | null {
  const m = t.managementFee.match(/(\d+(?:\.\d+)?)\s*%/);
  return m ? Number(m[1]) / 100 : null;
}

/** Each partner's class and annual management fee at the headline rate and at their class's rate (on commitments). */
export function feeSchedule(fundId: string, t: Terms) {
  const base = headlineFeeRate(t);
  const rows = capitalAccounts
    .filter((a) => a.fundId === fundId)
    .map((a) => {
      const c = classFor(t, a.investorId);
      const headline = base === null ? null : a.commitment * base;
      const net = headline === null ? null : headline * (1 - c.feeDiscount);
      return { investorId: a.investorId, commitment: a.commitment, cls: c, headline, net, discount: headline === null || net === null ? null : headline - net };
    });
  const sum = (k: "headline" | "net" | "discount") => (base === null ? null : rows.reduce((n, r) => n + (r[k] ?? 0), 0));
  return { base, rows, headline: sum("headline"), net: sum("net"), discount: sum("discount") };
}

/** One line per class, for the change log: "Class B · 25% off the fee · 15% carry". */
export const describeClasses = (t: Terms) =>
  classesOf(t)
    .map((c) => `${c.name}: ${c.feeDiscount ? `${+(c.feeDiscount * 100).toFixed(2)}% off the fee` : "headline fee"}, ${+(c.carryRate * 100).toFixed(2)}% carry`)
    .join("; ");
export const describeClassOf = (t: Terms, fundId: string) => {
  const cs = classesOf(t);
  const n = (id: string) => capitalAccounts.filter((a) => a.fundId === fundId && classFor(t, a.investorId).id === id).length;
  return cs.map((c) => `${c.name}: ${n(c.id)} partner${n(c.id) === 1 ? "" : "s"}`).join("; ");
};

export type Version = {
  version: number;
  status: "proposed" | "approved" | "applied" | "rejected";
  terms: Terms;
  changes: Change[];
  reason: string;
  effective: string;
  preparedBy: string;
  preparedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  confirmedBy?: string;
  confirmedAt?: string;
  rejectedBy?: string;
  rejectedNote?: string;
};

const KEY = "aurum-economics-v1";
type State = Record<string, Version[]>;
const EMPTY: State = {};
let state: State | null = null;
const listeners = new Set<() => void>();

function load(): State {
  if (state) return state;
  try {
    state = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as State;
  } catch {
    state = {};
  }
  return state;
}
function save(next: State) {
  state = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: changes last for this visit */
  }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      state = null;
      l();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
};

export const seedTerms = (f: Fund): Terms => ({
  managementFee: f.managementFee,
  carry: f.carry,
  hurdle: f.hurdle,
  term: f.term,
  hurdleRate: f.hurdleRate,
  carryRate: f.carryRate,
});

/** Version 1: the terms the vehicle was set up with. */
const original = (f: Fund): Version => ({
  version: 1,
  status: "applied",
  terms: seedTerms(f),
  changes: [],
  reason: "Terms entered when the vehicle was set up",
  effective: f.firstClose,
  preparedBy: "Set-up",
  preparedAt: f.firstClose,
});

export function versionsOf(s: State, f: Fund): Version[] {
  return [original(f), ...(s[f.id] ?? [])];
}
export const currentOf = (vs: Version[]) => [...vs].reverse().find((v) => v.status === "applied")!;
export const openOf = (vs: Version[]) => vs.find((v) => v.status === "proposed" || v.status === "approved");

/** Every version of one fund, newest last, with the one in force and any change waiting for a decision. */
export function useEconomics(fundId: string) {
  const s = useSyncExternalStore(subscribe, load, () => EMPTY);
  const f = fundById(fundId)!;
  const versions = versionsOf(s, f);
  return { versions, current: currentOf(versions), open: openOf(versions) };
}

const now = () => new Date().toISOString();
function patch(fundId: string, version: number, fn: (v: Version) => Version) {
  const s = load();
  save({ ...s, [fundId]: (s[fundId] ?? []).map((v) => (v.version === version ? fn(v) : v)) });
}

export function propose(fundId: string, v: Pick<Version, "terms" | "changes" | "reason" | "effective" | "preparedBy">) {
  const s = load();
  const all = versionsOf(s, fundById(fundId)!);
  if (openOf(all)) throw new Error("A change is already waiting for a decision");
  save({ ...s, [fundId]: [...(s[fundId] ?? []), { ...v, version: all.length + 1, status: "proposed", preparedAt: now() }] });
}
export const approve = (fundId: string, version: number, by: string) => patch(fundId, version, (v) => ({ ...v, status: "approved", approvedBy: by, approvedAt: now() }));
export const confirm = (fundId: string, version: number, by: string) => patch(fundId, version, (v) => ({ ...v, status: "applied", confirmedBy: by, confirmedAt: now() }));
export const reject = (fundId: string, version: number, by: string, note: string) =>
  patch(fundId, version, (v) => ({ ...v, status: "rejected", rejectedBy: by, rejectedNote: note }));

export const showTerm = (key: TermKey, v: string | number) => (typeof v === "number" ? `${+(v * 100).toFixed(2)}%` : v);

/* ───────────── the ledger reads the classes in force ───────────── */

/** Applied versions that define classes, as the ledger's pricing timeline. Versions with one class at headline terms add nothing. */
export function pricingTimeline(vs: Version[]): PricingTimeline {
  return vs
    .filter((v) => v.status === "applied" && v.terms.classes?.length)
    .sort((a, b) => a.effective.localeCompare(b.effective) || a.version - b.version)
    .map((v) => ({ version: v.version, effective: v.effective, classes: v.terms.classes!, classOf: v.terms.classOf ?? {} }));
}

/** A fund's books with its share classes applied. On the server and before hydration: headline terms, as stored. */
export function useBooks(fundId: string, asOf: string = TODAY): Books {
  const s = useSyncExternalStore(subscribe, load, () => EMPTY);
  const f = fundById(fundId);
  return buildBooks(fundId, asOf, f ? pricingTimeline(versionsOf(s, f)) : undefined);
}

/** Every capital call with class pricing applied, by id. */
export function usePricedCalls(): Map<string, CallRecord> {
  const s = useSyncExternalStore(subscribe, load, () => EMPTY);
  const out = new Map<string, CallRecord>();
  for (const f of funds) for (const c of buildBooks(f.id, TODAY, pricingTimeline(versionsOf(s, f))).calls) out.set(c.id, c);
  return out;
}

/** The latest notice date among a fund's issued calls: class changes can't take effect before it. */
export function lastIssuedNotice(fundId: string): string | null {
  return (
    buildBooks(fundId)
      .calls.filter((c) => c.status !== "Draft")
      .map((c) => c.noticeDate)
      .sort()
      .at(-1) ?? null
  );
}
