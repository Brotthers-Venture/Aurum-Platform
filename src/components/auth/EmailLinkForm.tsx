"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, MailCheck } from "lucide-react";
import { Field, inputClass } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui";
import { rememberedEmail, rememberEmail, sendPasswordLink, signInWithPassword, supabaseBrowser } from "@/lib/supabase/client";

/**
 * Real sign-in: email and password. The email is remembered on this browser and the session lasts, so a returning
 * person types only their password, or nothing at all. A link is emailed only to set or reset the password.
 */
export function EmailLinkForm({ next, variant = "brand" }: { next: string; variant?: "brand" | "aurum" }) {
  const [email, setEmail] = useState("");
  const [known, setKnown] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const pw = useRef<HTMLInputElement>(null);
  const router = useRouter();
  // a fresh request, so the server sees the new session cookie
  const go = (to: string) => {
    router.push(to.startsWith("/") ? to : "/admin");
    router.refresh();
  };

  useEffect(() => {
    const saved = rememberedEmail();
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only values, read once after hydration
      setEmail(saved);
      setKnown(true);
    }
     
    if (new URLSearchParams(window.location.search).get("link") === "expired") setError("That link has expired or was opened on another device. Send a new one.");
    supabaseBrowser()
      ?.auth.getUser()
      .then(({ data }) => setSession(data.user?.email ?? null));
  }, []);
  useEffect(() => {
    if (known) pw.current?.focus();
  }, [known]);

  if (session)
    return (
      <div className="mt-6">
        <p className="text-[14px] text-ink-900">
          Signed in as <span className="font-semibold">{session}</span>.
        </p>
        <Button variant={variant} size="lg" className="mt-5 w-full" onClick={() => go(next)}>
          Continue
        </Button>
        <button
          type="button"
          onClick={async () => {
            await supabaseBrowser()?.auth.signOut();
            setSession(null);
          }}
          className="mt-4 text-[13px] text-stone-500 underline-offset-4 hover:text-ink-900 hover:underline"
        >
          Sign out
        </button>
      </div>
    );

  if (sentTo)
    return (
      <div className="mt-6">
        <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-ink-900">
          <MailCheck size={18} strokeWidth={1.7} className="mt-[2px] shrink-0 text-stone-500" />
          <span>
            If <span className="font-semibold">{sentTo}</span> has access, a link to set your password is on its way. Open it on this device; it works once.
          </span>
        </p>
        <button type="button" onClick={() => setSentTo(null)} className="mt-5 text-[13px] text-stone-500 underline-offset-4 hover:text-ink-900 hover:underline">
          Back to sign in
        </button>
      </div>
    );

  const address = email.trim().toLowerCase();
  const validEmail = /^\S+@\S+\.\S+$/.test(address);

  return (
    <>
      <form
        className="mt-6 space-y-5"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (!validEmail) return setError("Enter your email address.");
          if (!password) return setError("Enter your password.");
          setError(null);
          setBusy(true);
          const res = await signInWithPassword(address, password);
          setBusy(false);
          if (res.error) return setError(res.error);
          rememberEmail(address);
          go(next);
        }}
      >
        {known ? (
          <div>
            <div className="text-[12.5px] font-semibold text-ink-900">Email address</div>
            <div className="mt-1.5 flex items-center justify-between gap-3 text-[14px] text-ink-900">
              <span className="truncate">{email}</span>
              <button
                type="button"
                onClick={() => {
                  setKnown(false);
                  setEmail("");
                  rememberEmail(null);
                }}
                className="shrink-0 text-[12.5px] text-stone-500 underline-offset-4 hover:text-ink-900 hover:underline"
              >
                Use another email
              </button>
            </div>
          </div>
        ) : (
          <Field label="Email address">
            <input type="email" autoComplete="username" className={inputClass} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        )}
        <Field label="Password">
          <input ref={pw} type="password" autoComplete="current-password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-[12.5px] text-[#9A4422]">
            {error}
          </p>
        )}
        <Button type="submit" variant={variant} size="lg" className="w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <button
        type="button"
        onClick={async () => {
          if (!validEmail) return setError("Enter your email address first.");
          setError(null);
          setBusy(true);
          const res = await sendPasswordLink(address);
          setBusy(false);
          if (res.error) return setError(res.error);
          setSentTo(address);
        }}
        className="mt-4 text-[13px] text-stone-500 underline-offset-4 hover:text-ink-900 hover:underline"
      >
        Set or reset your password
      </button>
      <p className="mt-6 flex items-start gap-2 text-[12px] text-stone-500">
        <Lock size={13} strokeWidth={1.8} className="mt-[2px] shrink-0" />
        Access is by invitation from your administrator.
      </p>
    </>
  );
}
