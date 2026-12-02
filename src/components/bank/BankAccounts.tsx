"use client";

import { useCallback, useEffect, useState } from "react";
import { Landmark, Plus, RefreshCw } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { cx } from "@/components/ui";

/**
 * A family's bank accounts, connected through Stripe Financial Connections. The person logs in to their bank in
 * Stripe's own window; the platform never sees bank passwords and keeps only accounts, balances and transactions.
 */

type Account = {
  id: string;
  org: string;
  institution: string;
  display_name: string;
  last4: string;
  category: string;
  subcategory: string;
  status: string;
  currency: string;
  current_balance: number | null;
  available_balance: number | null;
  balance_at: string | null;
  transactions_at: string | null;
  fund: string | null;
};
type Txn = { id: string; account_id: string; amount: number; currency: string; description: string; status: string; transacted_at: string };

type StripeJs = {
  collectFinancialConnectionsAccounts: (o: { clientSecret: string }) => Promise<{ financialConnectionsSession?: { accounts: unknown[] }; error?: { message: string } }>;
};
declare global {
  interface Window {
    Stripe?: (key: string) => StripeJs;
  }
}

const PK = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
const test = PK.startsWith("pk_test_");

function loadStripe(): Promise<StripeJs> {
  return new Promise((resolve, reject) => {
    if (window.Stripe) return resolve(window.Stripe(PK));
    const s = document.createElement("script");
    s.src = "https://js.stripe.com/v3/";
    s.onload = () => (window.Stripe ? resolve(window.Stripe(PK)) : reject(new Error("Stripe didn't load")));
    s.onerror = () => reject(new Error("Couldn't reach Stripe"));
    document.head.appendChild(s);
  });
}

async function post<T>(path: string, body: object): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? "Something went wrong");
  return json;
}

const money = (n: number | null, currency = "usd") => (n === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(n));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");
const kind = (a: Account) => (a.subcategory || a.category).replace(/_/g, " ");

export function BankAccounts({ org, compact, funds }: { org?: string; compact?: boolean; /** a GP's funds: each account is labelled with the fund it serves */ funds?: string[] }) {
  const forFunds = funds !== undefined;
  const [fund, setFund] = useState("");
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    if (!sb) return setAccounts([]);
    let q = sb.from("linked_accounts").select("*").order("connected_at");
    if (org) q = q.eq("org", org);
    const { data, error } = await q;
    if (error) setMessage(/linked_accounts/.test(error.message) ? "Bank connections need the 2 December database update." : error.message);
    setAccounts((data ?? []) as Account[]);
  }, [org]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the database after the page is on screen
    void load();
  }, [load]);
  useEffect(() => {
    if (!open) return;
    let on = true;
    void supabaseBrowser()!
      .from("linked_transactions")
      .select("*")
      .eq("account_id", open)
      .order("transacted_at", { ascending: false })
      .limit(100)
      .then(({ data }) => on && setTxns((data ?? []) as Txn[]));
    return () => {
      on = false;
    };
  }, [open, accounts]);

  const connect = async () => {
    setMessage(null);
    if (!PK) return setMessage("Bank connections aren't set up yet: the Stripe publishable key is missing in Vercel.");
    if (forFunds && !fund.trim()) return setMessage("Enter which fund or vehicle the account is for, then connect.");
    setBusy("connect");
    try {
      const { clientSecret, sessionId, org: o } = await post<{ clientSecret: string; sessionId: string; org: string }>("/api/bank/session", { org });
      const stripe = await loadStripe();
      const r = await stripe.collectFinancialConnectionsAccounts({ clientSecret });
      if (r.error) throw new Error(r.error.message);
      if (!r.financialConnectionsSession?.accounts.length) {
        setMessage("No account was connected.");
        return;
      }
      const { saved } = await post<{ saved: number }>("/api/bank/save", { sessionId, org: o, fund: forFunds ? fund : undefined });
      setMessage(`${saved} account${saved === 1 ? "" : "s"} connected. Press Refresh on an account to bring in its transactions.`);
      await load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const refresh = async (id: string) => {
    setBusy(id);
    setMessage(null);
    try {
      const r = await post<{ transactions: number }>("/api/bank/refresh", { accountId: id });
      setMessage(
        r.transactions ? `Updated · ${r.transactions} recent transactions` : "Balance updated. Transactions can take a few minutes to arrive from the bank the first time.",
      );
      await load();
      setOpen(id);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const disconnect = async (id: string) => {
    setBusy(id);
    try {
      await post("/api/bank/disconnect", { accountId: id });
      setConfirm(null);
      setMessage("Disconnected. Past balances and transactions are kept.");
      await load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const live = (accounts ?? []).filter((a) => a.status !== "disconnected");
  // A GP's accounts read fund by fund.
  const shown = forFunds && accounts ? [...accounts].sort((x, y) => (x.fund ?? "").localeCompare(y.fund ?? "")) : (accounts ?? []);
  const total = live.filter((a) => a.category === "cash" && a.currency === "usd").reduce((s, a) => s + (a.current_balance ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {!compact && <h2 className="text-[20px] font-semibold text-ink-900">Bank accounts</h2>}
          <p className="mt-1 max-w-[620px] text-[12.5px] leading-relaxed text-stone-600">
            {forFunds
              ? "Each fund's operating accounts, connected through Stripe: the bank login happens in Stripe's window, and we never see the password. Balances and transactions, read only."
              : "Connect accounts through Stripe: you log in to your bank in Stripe's window, and we never see your bank password. We keep balances and transactions, read only."}
          </p>
        </div>
        <div className="flex items-end gap-2">
          {forFunds && (
            <label className="text-[11.5px] text-stone-500">
              For fund or vehicle
              <input
                list="bank-funds"
                value={fund}
                onChange={(e) => setFund(e.target.value)}
                placeholder="e.g. STX-Anchor"
                className="mt-1 block h-9 w-[220px] rounded-[8px] border border-stone-300 bg-white px-2.5 text-[13px] text-ink-900 focus:border-ink-900 focus:outline-none"
              />
              <datalist id="bank-funds">
                {[...new Set([...(funds ?? []), ...(accounts ?? []).map((a) => a.fund).filter(Boolean)])].map((f) => (
                  <option key={f} value={f!} />
                ))}
              </datalist>
            </label>
          )}
          <button
            onClick={connect}
            disabled={busy === "connect"}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[13px] font-semibold disabled:opacity-60"
            style={{ background: "var(--d-accent-fill, var(--tenant-ink))", color: "var(--d-on-accent, #fff)" }}
          >
            <Plus size={14} /> {busy === "connect" ? "Opening…" : "Connect a bank"}
          </button>
        </div>
      </div>
      {test && (
        <p className="rounded-[8px] border border-stone-200 bg-stone-50 px-3 py-2 text-[12px] text-stone-600">
          Test mode: Stripe shows test banks with sample data. Choose any of them; no real login is needed.
        </p>
      )}
      {message && (
        <p role="status" className="text-[12.5px] text-ink-900">
          {message}
        </p>
      )}
      {accounts && live.length > 0 && (
        <div className="text-[12.5px] text-stone-600">
          Cash across connected accounts: <span className="num font-semibold text-ink-900">{money(total)}</span>
        </div>
      )}
      {!accounts ? (
        <div className="min-h-[120px]" />
      ) : !accounts.length ? (
        <div className="rounded-[12px] border border-dashed border-stone-300 px-6 py-10 text-center text-[13px] text-stone-500">No bank accounts connected yet.</div>
      ) : (
        <ul className="divide-y divide-stone-100 rounded-[12px] border border-stone-200 bg-white">
          {shown.map((a) => (
            <li key={a.id}>
              <div className="flex items-center gap-4 px-5 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-stone-100 text-stone-600">
                  <Landmark size={16} />
                </span>
                <button onClick={() => setOpen(open === a.id ? null : a.id)} className="min-w-0 flex-1 text-left">
                  <div className="truncate text-[13.5px] font-semibold text-ink-900">
                    {a.display_name || kind(a)} {a.last4 && <span className="font-normal text-stone-500">•• {a.last4}</span>}
                  </div>
                  <div className="text-[11.5px] capitalize text-stone-500">
                    {a.fund && <span className="normal-case font-semibold text-ink-900">{a.fund} · </span>}
                    {a.institution} · {kind(a)}
                    {a.status === "disconnected" && <span className="normal-case text-[#9A4422]"> · disconnected</span>}
                  </div>
                </button>
                <div className="text-right">
                  <div className="num text-[14px] font-semibold text-ink-900">{money(a.current_balance, a.currency)}</div>
                  <div className="text-[11px] text-stone-500">as of {when(a.balance_at)}</div>
                </div>
                {a.status !== "disconnected" && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => refresh(a.id)}
                      disabled={busy === a.id}
                      aria-label={`Refresh ${a.display_name}`}
                      className="flex h-8 items-center gap-1 rounded-[8px] border border-stone-200 px-2.5 text-[12px] font-semibold text-ink-900 hover:bg-stone-50 disabled:opacity-60"
                    >
                      <RefreshCw size={12} className={cx(busy === a.id && "animate-spin")} /> Refresh
                    </button>
                    {confirm === a.id ? (
                      <>
                        <button onClick={() => disconnect(a.id)} className="h-8 rounded-[8px] px-2.5 text-[12px] font-semibold text-[#9A4422] hover:bg-stone-50">
                          Confirm disconnect
                        </button>
                        <button onClick={() => setConfirm(null)} className="h-8 rounded-[8px] px-2 text-[12px] text-stone-500">
                          Keep
                        </button>
                      </>
                    ) : (
                      <button onClick={() => setConfirm(a.id)} className="h-8 rounded-[8px] px-2.5 text-[12px] text-stone-500 hover:text-ink-900">
                        Disconnect
                      </button>
                    )}
                  </div>
                )}
              </div>
              {open === a.id && (
                <div className="border-t border-stone-100 bg-stone-50 px-5 py-3">
                  {!txns.length ? (
                    <p className="text-[12px] text-stone-500">No transactions yet. Press Refresh to bring them in.</p>
                  ) : (
                    <table className="w-full text-[12.5px]">
                      <tbody>
                        {txns.map((t) => (
                          <tr key={t.id} className="border-b border-stone-200/70 last:border-0">
                            <td className="num w-[90px] py-1.5 text-stone-500">{new Date(t.transacted_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td>
                            <td className="py-1.5 text-ink-900">
                              {t.description}
                              {t.status === "pending" && <span className="ml-1.5 text-[11px] text-stone-400">pending</span>}
                            </td>
                            <td className={cx("num py-1.5 text-right", t.amount < 0 ? "text-ink-900" : "text-[#2F6B3B]")}>{money(t.amount, t.currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
