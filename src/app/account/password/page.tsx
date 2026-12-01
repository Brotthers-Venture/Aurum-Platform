"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShell, Field, inputClass } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Choose a new password, after opening the link from the email. The link has signed the person in on this device. */
export default function SetPasswordPage() {
  const router = useRouter();
  const [who, setWho] = useState<string | null | undefined>(undefined);
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no sign-in in the demo
      setWho(null);
      return;
    }
    sb.auth.getUser().then(({ data }) => setWho(data.user?.email ?? null));
  }, []);

  return (
    <AuthShell>
      <h2 className="font-serif text-[24px] leading-tight text-ink-900">Set your password</h2>
      {who === undefined ? (
        <p className="mt-2 text-[13px] text-stone-500">Checking your link…</p>
      ) : who === null ? (
        <p className="mt-2 text-[13.5px] leading-relaxed text-stone-600">
          This page opens from the link in your email, on the same device you asked for it from. Go back to{" "}
          <a href="/login" className="font-semibold text-ink-900 underline underline-offset-4">
            sign in
          </a>{" "}
          and choose “Set or reset your password” to get a new link.
        </p>
      ) : done ? (
        <>
          <p className="mt-2 text-[13.5px] text-stone-600">Password saved. From now on, sign in with {who} and this password.</p>
          <Button variant="primary" size="lg" className="mt-6 w-full" onClick={() => router.push("/admin")}>
            Continue
          </Button>
        </>
      ) : (
        <form
          className="mt-6 space-y-5"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (pw.length < 12) return setError("Use at least 12 characters.");
            if (pw !== again) return setError("The two passwords don't match.");
            setError(null);
            setBusy(true);
            const { error: err } = await supabaseBrowser()!.auth.updateUser({ password: pw });
            setBusy(false);
            if (err) return setError(/same/i.test(err.message) ? "Choose a password you haven't used before." : "The password couldn't be saved. Try again.");
            try {
              window.localStorage.setItem("aurum-last-email", who);
            } catch {}
            setDone(true);
          }}
        >
          <p className="text-[13px] text-stone-500">For {who}. At least 12 characters; a passphrase is easiest to remember.</p>
          <Field label="New password">
            <input type="password" autoComplete="new-password" className={inputClass} value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
          <Field label="Repeat it">
            <input type="password" autoComplete="new-password" className={inputClass} value={again} onChange={(e) => setAgain(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="text-[12.5px] text-[#9A4422]">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
            {busy ? "Saving…" : "Save password"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
