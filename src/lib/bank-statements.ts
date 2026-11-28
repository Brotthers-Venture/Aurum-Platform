"use client";

/**
 * Bank statement balances recorded by the firm until banks are connected. Each record is what a statement shows
 * for one account at one date, entered by a person from the statement they hold, with who entered it and when.
 * Kept in this browser until the database is connected.
 */
import { useSyncExternalStore } from "react";
import { bankAccounts, type BankAccount } from "@/lib/data";

export type StatementBalance = { accountId: string; date: string; balance: number; enteredBy: string; enteredAt: string; note?: string };

const KEY = "aurum-bank-statements-v1";
const EMPTY: StatementBalance[] = [];
let state: StatementBalance[] | null = null;
const listeners = new Set<() => void>();

function load(): StatementBalance[] {
  if (state) return state;
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    state = Array.isArray(v) ? (v as StatementBalance[]) : [];
  } catch {
    state = [];
  }
  return state;
}
function save(next: StatementBalance[]) {
  state = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: lasts for this visit */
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

export const useStatements = () => useSyncExternalStore(subscribe, load, () => EMPTY);
export const recordStatement = (s: StatementBalance) => save([...load().filter((x) => !(x.accountId === s.accountId && x.date === s.date)), s]);
export const removeStatement = (accountId: string, date: string) => save(load().filter((x) => !(x.accountId === accountId && x.date === date)));

/** The most recent recorded balance for an account. */
export const latestFor = (all: StatementBalance[], accountId: string) => all.filter((s) => s.accountId === accountId).sort((a, b) => b.date.localeCompare(a.date))[0];

/**
 * A fund's bank position from recorded statements: the sum of each account's latest balance, the earliest of
 * those dates (the position is only as current as its oldest statement), and which accounts have none yet.
 */
export function bankPosition(all: StatementBalance[], fundId: string) {
  const accounts: BankAccount[] = bankAccounts.filter((b) => b.fundId === fundId);
  const latest = accounts.map((a) => ({ a, s: latestFor(all, a.id) }));
  const recorded = latest.filter((x) => x.s);
  return {
    accounts,
    total: recorded.reduce((t, x) => t + x.s!.balance, 0),
    asOf: recorded.length ? recorded.map((x) => x.s!.date).sort()[0] : undefined,
    missing: latest.filter((x) => !x.s).map((x) => x.a),
  };
}
