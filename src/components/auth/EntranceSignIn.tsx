"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { AuthShell, Field, inputClass } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui";
import { useBrand } from "@/components/brand/BrandProvider";
import { doorOpen, entranceById } from "@/lib/entrances";
import { EmailLinkForm } from "@/components/auth/EmailLinkForm";
import { supabaseConfigured } from "@/lib/supabase/config";
import { DoorHeader } from "@/components/auth/DoorChooser";

/** Sign-in for one door (investors, clients, a client company, a solution), in that door's look. */
export function EntranceSignIn({ id }: { id: string }) {
  const { brand } = useBrand();
  const router = useRouter();
  const door = entranceById(brand, id);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  // a door the firm's solutions don't open (a client portal without Multi-Family Office) doesn't exist here
  if (!door || !doorOpen(brand, door.id))
    return (
      <div className="flex min-h-screen items-center justify-center p-8 text-center text-[14px] text-stone-600">
        This entrance doesn’t exist.{" "}
        <Link href="/login" className="ml-1 underline">
          Go to sign-in
        </Link>
      </div>
    );
  const welcome = door.org ? `Welcome to ${door.name}` : door.group === "Solutions" ? door.name : `Welcome to ${brand.legalName}`;
  return (
    <AuthShell entrance={id}>
      <DoorHeader name={door.org ? door.name : door.group === "Investors" ? "Investor portal" : door.group === "Clients" ? "Client portal" : door.name} href="/login" />
      <h2 className="font-serif text-[26px] leading-tight text-ink-900">Sign in</h2>
      <p className="mt-1.5 text-[13px] text-stone-500">
        {door.org
          ? welcome.replace(/^Welcome to /, "To ")
          : door.group === "Investors"
            ? "To your investor account."
            : door.group === "Clients"
              ? "To your client portal."
              : `To ${door.name}.`}
      </p>
      {supabaseConfigured ? (
        <EmailLinkForm next={door.to} />
      ) : (
        <>
          <form
            className="mt-6 space-y-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!/^\S+@\S+\.\S+$/.test(email)) return setError("Enter your email address.");
              setError(null);
              router.push(door.to);
            }}
          >
            <Field label="Email address">
              <input type="email" autoComplete="username" className={inputClass} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password">
              <input type="password" autoComplete="current-password" className={inputClass} defaultValue="" />
            </Field>
            {error && <p className="text-[12.5px] text-[#9A4422]">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full">
              Continue
            </Button>
          </form>
          <p className="mt-6 flex items-start gap-2 text-[12px] text-stone-500">
            <Lock size={13} strokeWidth={1.8} className="mt-[2px] shrink-0" />
            Multi-factor authentication is required for every session.
          </p>
          <p className="mt-4 rounded-[8px] bg-stone-50 px-3.5 py-3 text-[12px] leading-relaxed text-stone-500">
            <span className="font-semibold text-stone-600">Preview.</span> Any password works. The look of this page is set in Brand &amp; white label → Entrances.
          </p>
        </>
      )}
    </AuthShell>
  );
}
