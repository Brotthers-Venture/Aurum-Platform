"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { useBrand } from "@/components/brand/BrandProvider";
import { solutions } from "@/lib/solutions";
import { cx } from "@/components/ui";

const LAST = "aurum-last-door";
export const rememberDoor = (id: string) => {
  try {
    window.localStorage.setItem(LAST, id);
  } catch {}
};

type Door = { id: string; name: string; who: string; href?: string };

/**
 * The first step of signing in: where the person is going. The team console opens its form here; every other door
 * has its own address and look. The last door used on this browser comes first.
 */
export function DoorChooser({ onTeam }: { onTeam: () => void }) {
  const { brand } = useBrand();
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration
      setLast(window.localStorage.getItem(LAST));
    } catch {}
  }, []);

  const main: Door[] = [
    { id: "investor", name: "Investor portal", who: "Statements, capital calls, distributions and tax documents", href: "/enter/investor" },
    { id: "client", name: "Client portal", who: "Entities, accounts and documents", href: "/enter/client" },
    { id: "firm", name: "Team console", who: `For the ${brand.name} team` },
  ];
  const direct: Door[] = [
    ...solutions.filter((s) => s.live).map((s) => ({ id: `solution:${s.id}`, name: s.name, who: s.summary, href: `/enter/${s.id}` })),
    { id: "incorporate", name: "Form a new company", who: "Start an application; about fifteen minutes", href: "/incorporate" },
  ];
  const all = [...main, ...direct];
  const lastDoor = all.find((d) => d.id === last);
  const ordered = lastDoor ? [lastDoor, ...main.filter((d) => d.id !== lastDoor.id)] : main;

  const row = (d: Door, tag?: string) => {
    const body = (
      <>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="text-[14.5px] font-semibold text-ink-900">{d.name}</span>
            {tag && <span className="text-[11px] font-medium text-stone-500">{tag}</span>}
          </span>
          <span className="mt-0.5 block truncate text-[12.5px] text-stone-500">{d.who}</span>
        </span>
        <ArrowUpRight
          size={17}
          strokeWidth={1.7}
          className="shrink-0 text-stone-400 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink-900"
        />
      </>
    );
    const cls = "group flex w-full items-center gap-4 border-b border-stone-200/80 py-3.5 text-left last:border-0";
    return d.href ? (
      <Link key={d.id} href={d.href} onClick={() => rememberDoor(d.id)} className={cls}>
        {body}
      </Link>
    ) : (
      <button
        key={d.id}
        type="button"
        onClick={() => {
          rememberDoor(d.id);
          onTeam();
        }}
        className={cls}
      >
        {body}
      </button>
    );
  };

  return (
    <div>
      <h2 className="font-serif text-[28px] leading-tight text-ink-900">Sign in</h2>
      <p className="mt-1.5 text-[13.5px] text-stone-500">Where would you like to go?</p>
      <nav aria-label="Where to sign in" className="mt-5">
        {ordered.map((d, i) => row(d, i === 0 && lastDoor ? "Last used" : undefined))}
      </nav>
      <details className="group/more mt-4">
        <summary className="cursor-pointer list-none text-[12.5px] font-semibold text-stone-500 hover:text-ink-900 [&::-webkit-details-marker]:hidden">
          <span className="inline-block transition-transform group-open/more:rotate-90">›</span> Go straight to a solution
        </summary>
        <div className={cx("mt-2")}>{direct.filter((d) => d.id !== lastDoor?.id).map((d) => row(d))}</div>
      </details>
    </div>
  );
}

/** Above a door's form: which door this is, and the way back to the choice. */
export function DoorHeader({ name, onBack, href }: { name: string; onBack?: () => void; href?: string }) {
  const inner = (
    <>
      <ArrowLeft size={14} /> {name}
    </>
  );
  const cls = "mb-5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-stone-500 hover:text-ink-900";
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onBack} className={cls}>
      {inner}
    </button>
  );
}
