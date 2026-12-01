"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AurumLogo, markPath } from "@/components/brand/Logo";
import { LoginStage } from "./LoginStage";
import { useBrand } from "@/components/brand/BrandProvider";
import type { Brand } from "@/lib/brand";
import { resolveLook, type ResolvedLook } from "@/lib/entrances";

/** A door's backdrop: the brand field, the gold photograph, a plain field in the brand's ink, an accent glow, or a picture. */
export function EntranceBackdrop({
  brand,
  look,
  field,
}: {
  brand: Brand;
  look: Pick<ResolvedLook, "backdrop" | "image">;
  /** kept for callers: the panel always carries white type */
  tone?: "dark" | "light";
  /** kept for callers: every backdrop is still now */
  still?: boolean;
  /** colours for the brand field (a manager's portal uses its own) */
  field?: { ink: string; accent: string };
}) {
  if (look.backdrop === "image" && look.image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={look.image} alt="" className="absolute inset-0 h-full w-full object-cover" />;
  }
  if (look.backdrop === "ink")
    return (
      <div
        className="absolute inset-0"
        style={{ background: `radial-gradient(120% 90% at 30% 20%, color-mix(in oklab, ${brand.colors.metal} 45%, ${brand.colors.ink}) 0%, ${brand.colors.ink} 60%)` }}
      />
    );
  if (look.backdrop === "stone")
    return (
      <div
        className="absolute inset-0"
        style={{ background: `radial-gradient(120% 90% at 70% 30%, ${brand.colors.accent} 0%, color-mix(in oklab, ${brand.colors.ink} 70%, ${brand.colors.canvas}) 70%)` }}
      />
    );
  if (look.backdrop === "gold") return <Image src="/brand/login-bg.jpg" alt="" fill priority sizes="100vw" className="object-cover" />;
  return <BrandPanel ink={field?.ink ?? brand.colors.ink} accent={field?.accent ?? brand.colors.accent} shape={brand.mark} />;
}

/** One hexagon cell of the honeycomb, pointy-top, radius r, centred on (x, y). */
const hex = (x: number, y: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${i ? "L" : "M"}${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`;
  }).join("") + "Z";
const R = 30;
const HONEYCOMB = (() => {
  const w = Math.sqrt(3) * R;
  const out: string[] = [];
  for (let row = -1; row < 22; row++) for (let col = -1; col < 14; col++) out.push(hex(col * w + (row % 2 ? w / 2 : 0), row * R * 1.5, R));
  return out.join("");
})();

/**
 * The brand panel: the brand's ink, with the mark as a watermark. A fine honeycomb fades in from the top corner and
 * one large outline of the mark runs off the panel's edge. Faint and still, like the engraving on a certificate.
 */
function BrandPanel({ ink, accent, shape }: { ink: string; accent: string; shape: Brand["mark"] }) {
  return (
    <div className="absolute inset-0" style={{ background: ink }}>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 640 900" preserveAspectRatio="xMaxYMin slice" aria-hidden>
        <defs>
          <radialGradient id="panel-fade" cx="1" cy="0" r="1.05">
            <stop offset="0" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.7" stopColor="#fff" stopOpacity="0.25" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="panel-mask">
            <rect width="640" height="900" fill="url(#panel-fade)" />
          </mask>
        </defs>
        <path d={HONEYCOMB} fill="none" stroke="#fff" strokeOpacity="0.055" strokeWidth="1" mask="url(#panel-mask)" />
        <g transform="translate(590 150) scale(1.65)">
          <path d={markPath(shape)} fill="none" stroke={accent} strokeOpacity="0.32" strokeWidth="0.7" />
        </g>
      </svg>
    </div>
  );
}

/** Kept for older callers: the firm entrance's backdrop. */
export function Backdrop({ brand }: { brand: Brand }) {
  return <EntranceBackdrop brand={brand} look={resolveLook(brand, "firm")} tone="dark" still />;
}

/** The sign-in stage for any door into the platform, in that door's look (see lib/entrances). */
export function AuthShell({ children, entrance = "firm" }: { children: ReactNode; entrance?: string }) {
  const { brand } = useBrand();
  const look = resolveLook(brand, entrance);
  // the brand panel always carries white type, in either theme
  const tone = "dark";
  return (
    <LoginStage
      sharp={look.backdrop !== "gold"}
      tone={tone}
      // the sign-in backdrop stays still: nothing should move while someone is entering a password
      background={<EntranceBackdrop brand={brand} look={look} tone={tone} still />}
      logo={<AurumLogo variant="white" height={40} priority />}
      statement={
        <>
          <h1 className="font-serif text-[54px] font-normal leading-[1.04] tracking-[-0.01em]">{look.headline}</h1>
          <div className="mt-7 h-px w-12" style={{ background: brand.colors.accent }} />
          <p className="mt-7 max-w-[420px] text-[15px] leading-relaxed text-white/75">{look.text}</p>
        </>
      }
      footer={
        <>
          <span>© 2026 {brand.legal.footer}</span>
          <span className="flex gap-6">
            <Link href={brand.legal.privacyUrl} className="underline-offset-4 hover:text-[#14181c] hover:underline">
              Privacy
            </Link>
            <Link href={brand.legal.termsUrl} className="underline-offset-4 hover:text-[#14181c] hover:underline">
              Legal
            </Link>
            <a href={`mailto:${brand.supportEmail}`} className="underline-offset-4 hover:text-[#14181c] hover:underline">
              Client services
            </a>
          </span>
        </>
      }
    >
      {children}
    </LoginStage>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-[12px] font-semibold text-ink-900">
        {label}
        {hint}
      </span>
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

export const inputClass =
  "h-11 w-full rounded-[3px] border border-stone-300 bg-white px-3.5 text-[14px] text-ink-900 placeholder:text-stone-400 transition-colors hover:border-stone-400 focus:border-ink-900 focus:outline-none focus:ring-1 focus:ring-ink-900";
