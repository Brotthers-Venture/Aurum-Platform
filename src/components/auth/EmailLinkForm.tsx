"use client";

import { useEffect, useState } from "react";
import { Lock, MailCheck } from "lucide-react";
import { Field, inputClass } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui";
import { sendSignInLink } from "@/lib/supabase/client";

/** Real sign-in: the person enters their email and receives a one-time link. Only invited people can sign in. */
export function EmailLinkForm({ next, variant = "brand" }: { next: string; variant?: "brand" | "aurum" }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the address after an expired link
    if (new URLSearchParams(window.location.search).get("link") === "expired") setError("That sign-in link has expired or was already used. Send a new one.");
  }, []);

  if (sentTo)
    return (
      <div className="mt-6">
        <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-ink-900">
          <MailCheck size={18} strokeWidth={1.7} className="mt-[2px] shrink-0 text-stone-500" />
          <span>
            If <span className="font-semibold">{sentTo}</span> has access, a sign-in link is on its way. Open it on this device. It works once and expires in one hour.
          </span>
        </p>
        <button type="button" onClick={() => setSentTo(null)} className="mt-5 text-[13px] text-stone-500 underline-offset-4 hover:text-ink-900 hover:underline">
          Use a different email
        </button>
      </div>
    );

  return (
    <>
      <form
        className="mt-6 space-y-5"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const address = email.trim().toLowerCase();
          if (!/^\S+@\S+\.\S+$/.test(address)) return setError("Enter your email address.");
          setError(null);
          setBusy(true);
          const res = await sendSignInLink(address, next);
          setBusy(false);
          if (res.error) return setError(res.error);
          setSentTo(address);
        }}
      >
        <Field label="Email address">
          <input type="email" autoComplete="username" className={inputClass} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-[12.5px] text-[#9A4422]">
            {error}
          </p>
        )}
        <Button type="submit" variant={variant} size="lg" className="w-full" disabled={busy}>
          {busy ? "Sending…" : "Email me a sign-in link"}
        </Button>
      </form>
      <p className="mt-6 flex items-start gap-2 text-[12px] text-stone-500">
        <Lock size={13} strokeWidth={1.8} className="mt-[2px] shrink-0" />
        Access is by invitation from your administrator.
      </p>
    </>
  );
}
