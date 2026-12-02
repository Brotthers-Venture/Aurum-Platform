"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AurumLogo } from "@/components/brand/Logo";

type Result = {
  status: "paid" | "pending" | "canceled" | "failed";
  description: string;
  amount: number;
  currency: string;
  mode: string;
  formation: { ref: string; company: string } | null;
  completedPage: boolean;
};

/** Where Stripe's payment page sends people back: confirms with Stripe and says what happened. */
export function PayReturn() {
  const q = useSearchParams();
  const id = q.get("session_id");
  const canceled = q.get("canceled");
  const ref = q.get("ref");
  const [r, setR] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    void fetch(`/api/billing/confirm?session_id=${encodeURIComponent(id)}`)
      .then(async (res) => {
        const j = await res.json();
        if (!res.ok) throw new Error(j.error ?? "Couldn't confirm the payment");
        setR(j as Result);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);
  const money = (n: number, c: string) => new Intl.NumberFormat("en-US", { style: "currency", currency: c.toUpperCase() }).format(n);
  let title = "Confirming your payment…";
  let text = "";
  if (canceled) {
    title = "Payment not completed";
    text = ref ? `Your request ${ref} is saved. You can pay by bank transfer instead; we'll email the details.` : "Nothing was charged. You can try again from where you started.";
  } else if (error) {
    title = "We couldn't confirm the payment";
    text = `${error}. If you were charged, we'll see it on our side; contact us with the time of payment.`;
  } else if (r) {
    if (r.status === "paid") {
      title = r.mode === "subscription" ? "Subscription active" : "Payment received";
      text = `${r.description} · ${money(r.amount, r.currency)}${r.mode === "subscription" ? ", billed automatically each period" : ""}.`;
    } else if (r.status === "pending" && r.completedPage) {
      title = "Payment submitted";
      text = `${r.description} · ${money(r.amount, r.currency)}. Bank payments take a few business days to clear; we'll confirm when they do.`;
    } else {
      title = "Payment not completed";
      text = "Nothing was charged.";
    }
  }
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--tenant-canvas)] px-6">
      <div className="w-full max-w-[460px] rounded-[16px] border border-stone-200 bg-white p-8 text-center shadow-sm">
        <div className="flex justify-center">
          <AurumLogo height={28} />
        </div>
        <h1 className="mt-6 text-[22px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h1>
        {text && <p className="mt-2 text-[13.5px] leading-relaxed text-stone-600">{text}</p>}
        {r?.formation && (
          <p className="mt-3 text-[13px] text-ink-900">
            Your reference: <span className="font-semibold">{r.formation.ref}</span> · {r.formation.company}. Nothing is filed until our team has reviewed it and the identity
            checks are clear.
          </p>
        )}
        <div className="mt-6 flex justify-center gap-3 text-[13px] font-semibold">
          <Link href="/client" className="rounded-[10px] border border-stone-300 px-4 py-2 text-ink-900 hover:border-ink-900">
            Go to your portal
          </Link>
        </div>
      </div>
    </main>
  );
}
