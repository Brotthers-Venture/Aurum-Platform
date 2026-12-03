"use client";

import { useEffect, useState } from "react";
import { Card, Pill } from "@/components/firm/kit";
import { supabaseBrowser } from "@/lib/supabase/client";

type Row = { id: string; kind: string; to_address: string; subject: string; status: "sent" | "failed"; error: string | null; created_at: string };

const KIND: Record<string, string> = {
  test: "Test",
  payment_page: "Payment page",
  payment_received: "Payment received",
  formation_received: "Formation request",
  team_payment_received: "Team notice",
  team_formation_received: "Team notice",
};

/** Email sending: a test to your own address, and the latest emails the platform sent. */
export function EmailStatus() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    let on = true;
    void sb
      .from("email_log")
      .select("id, kind, to_address, subject, status, error, created_at")
      .order("created_at", { ascending: false })
      .limit(25)
      .then(({ data }) => on && setRows((data ?? []) as Row[]));
    return () => {
      on = false;
    };
  }, [version]);

  return (
    <section className="mt-10">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-ink-900">Email</h2>
          <p className="mt-1 text-[12.5px] text-stone-500">Payment pages, payment confirmations and formation requests are emailed from the platform. Every email is kept here.</p>
        </div>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setNote(null);
            const res = await fetch("/api/email/test", { method: "POST" });
            const j = (await res.json().catch(() => ({}))) as { to?: string; error?: string };
            setNote(
              res.ok ? { ok: true, text: `Test email sent to ${j.to}. Check your inbox, and your spam folder.` } : { ok: false, text: j.error ?? "The test email didn't go." },
            );
            setBusy(false);
            setVersion((v) => v + 1);
          }}
          className="h-9 shrink-0 rounded-[10px] px-4 text-[13px] font-semibold disabled:opacity-50"
          style={{ background: "var(--d-accent-fill, var(--tenant-ink))", color: "var(--d-on-accent, #fff)" }}
        >
          {busy ? "Sending…" : "Send me a test email"}
        </button>
      </div>
      {note && <p className={`mt-3 text-[12.5px] ${note.ok ? "text-[var(--d-pos,#2F6B4F)]" : "text-[#9A4422]"}`}>{note.text}</p>}
      <Card className="mt-4">
        <table className="w-full text-[12.5px]">
          <tbody>
            {(rows ?? []).map((r) => (
              <tr key={r.id} className="border-b border-stone-200/70 last:border-0">
                <td className="num w-[150px] px-5 py-3 text-stone-500">
                  {new Date(r.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                </td>
                <td className="w-[140px] px-3 py-3 text-stone-600">{KIND[r.kind] ?? r.kind}</td>
                <td className="px-3 py-3 text-ink-900">
                  {r.subject}
                  <div className="text-[11.5px] text-stone-500">{r.to_address}</div>
                  {r.error && <div className="text-[11.5px] text-[#9A4422]">{r.error}</div>}
                </td>
                <td className="px-5 py-3 text-right">
                  <Pill tone={r.status === "sent" ? "good" : "bad"}>{r.status === "sent" ? "Sent" : "Not sent"}</Pill>
                </td>
              </tr>
            ))}
            {rows && !rows.length && (
              <tr>
                <td colSpan={4} className="px-5 py-8 text-center text-stone-500">
                  No emails sent yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </section>
  );
}
