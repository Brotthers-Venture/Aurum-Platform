"use client";

import { Fragment, useState } from "react";
import { cx, Status } from "@/components/ui";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { bankAccounts, fundById, type BankAccount } from "@/lib/data";
import { date, money } from "@/lib/format";
import { TODAY } from "@/lib/accounting/engine";
import { ledgerCash } from "@/lib/nav-admin";
import { bankPosition, latestFor, recordStatement, removeStatement, useStatements } from "@/lib/bank-statements";

const field = "h-8 rounded-[6px] border border-stone-200 bg-white px-2 text-[12.5px] text-ink-900 focus:border-ink-900 focus:outline-none";

/**
 * Fund bank accounts grouped by vehicle. For each fund: cash on its books (the ledger) beside the latest statement
 * balance of each account, and the difference. Statement balances are entered from the statement until banks are
 * connected; each entry shows who recorded it.
 */
export function BankPositions() {
  const statements = useStatements();
  const fundIds = [...new Set(bankAccounts.map((b) => b.fundId))];
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="overflow-x-auto rounded-[8px] border border-stone-200/70">
      <table className="w-full min-w-[860px] text-[12.5px]">
        <thead>
          <tr className="border-b border-stone-200 text-left text-[11.5px] text-stone-500">
            <th className="px-4 py-2.5 font-semibold">Account</th>
            <th className="px-2 py-2.5 font-semibold">Institution</th>
            <th className="px-2 py-2.5 font-semibold">Purpose</th>
            <th className="px-2 py-2.5 font-semibold">Connection</th>
            <th className="px-2 py-2.5 text-right font-semibold">Statement balance</th>
            <th className="px-4 py-2.5 font-semibold">Statement date</th>
          </tr>
        </thead>
        <tbody>
          {fundIds.map((fid) => {
            const f = fundById(fid)!;
            const pos = bankPosition(statements, fid);
            const cash = ledgerCash(fid);
            const recorded = pos.accounts.length - pos.missing.length;
            const diff = cash - pos.total;
            const reconciled = recorded > 0 && !pos.missing.length && Math.abs(diff) < 0.005;
            return (
              <Fragment key={fid}>
                <tr className="border-b border-stone-200 bg-stone-100/50">
                  <td colSpan={6} className="px-4 py-2.5">
                    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                      <span className="text-[13px] font-semibold text-ink-900">{f.shortName}</span>
                      <span className="text-stone-500">
                        Books (ledger, {date(TODAY)}) <span className="num font-semibold text-ink-900">{money(cash, f.currency)}</span>
                      </span>
                      <span className="text-stone-500">
                        Bank statements <span className="num font-semibold text-ink-900">{recorded ? money(pos.total, f.currency) : "none recorded"}</span>
                      </span>
                      <span className={cx("font-semibold", !recorded ? "text-stone-500" : reconciled ? "text-[var(--color-up)]" : "text-negative")}>
                        {!recorded
                          ? "Not reconciled"
                          : reconciled
                            ? "Reconciled"
                            : pos.missing.length
                              ? `Not reconciled · ${pos.missing.length} ${pos.missing.length === 1 ? "account" : "accounts"} without a statement`
                              : `Difference ${money(diff, f.currency)}`}
                      </span>
                    </div>
                  </td>
                </tr>
                {pos.accounts.map((b) => (
                  <AccountRow key={b.id} b={b} editing={editing === b.id} onEdit={(on) => setEditing(on ? b.id : null)} />
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AccountRow({ b, editing, onEdit }: { b: BankAccount; editing: boolean; onEdit: (on: boolean) => void }) {
  const statements = useStatements();
  const { user } = usePreviewRole();
  const s = latestFor(statements, b.id);
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(b.lastStatement);
  const value = Number(amount.replace(/,/g, ""));
  const valid = amount.trim() !== "" && Number.isFinite(value) && !!on;

  return (
    <tr className="border-b border-stone-100 align-top last:border-0">
      <td className="px-4 py-2.5">
        <div className="font-semibold text-ink-900">{b.accountName}</div>
        <div className="num text-[11.5px] text-stone-500">•••• {b.mask}</div>
      </td>
      <td className="px-2 py-2.5 text-stone-600">{b.institution}</td>
      <td className="px-2 py-2.5 text-stone-600">{b.type}</td>
      <td className="px-2 py-2.5">
        <Status value={b.connection} />
      </td>
      <td className="px-2 py-2.5 text-right">
        {editing ? (
          <form
            className="flex flex-wrap justify-end gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid) return;
              recordStatement({ accountId: b.id, date: on, balance: Math.round(value * 100) / 100, enteredBy: user.name, enteredAt: new Date().toISOString() });
              setAmount("");
              onEdit(false);
            }}
          >
            <input
              autoFocus
              aria-label={`Statement balance for ${b.accountName}`}
              inputMode="decimal"
              placeholder={`Balance in ${b.currency}`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={cx(field, "num w-[150px] text-right")}
            />
            <input aria-label="Statement date" type="date" value={on} onChange={(e) => setOn(e.target.value)} className={field} />
            <button disabled={!valid} className="h-8 rounded-[6px] bg-ink-900 px-2.5 text-[12px] font-semibold text-white disabled:opacity-40">
              Save
            </button>
            <button type="button" onClick={() => onEdit(false)} className="h-8 px-1.5 text-[12px] text-stone-500 hover:text-ink-900">
              Cancel
            </button>
          </form>
        ) : s ? (
          <span className="num font-semibold text-ink-900">{money(s.balance, b.currency)}</span>
        ) : (
          <span className="text-stone-500">—</span>
        )}
      </td>
      <td className="px-4 py-2.5">
        {s && !editing && (
          <div className="text-stone-600">
            {date(s.date)}
            <div className="text-[11.5px] text-stone-500">Recorded by {s.enteredBy}</div>
          </div>
        )}
        {!editing && (
          <div className="mt-0.5 flex gap-3">
            <button onClick={() => onEdit(true)} className="text-[12px] font-semibold text-ink-900 hover:underline">
              {s ? "Record new statement" : "Record statement balance"}
            </button>
            {s && (
              <button onClick={() => removeStatement(b.id, s.date)} className="text-[12px] text-stone-500 hover:text-ink-900">
                Remove
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}
