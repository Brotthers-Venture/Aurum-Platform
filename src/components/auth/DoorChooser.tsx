"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { useBrand } from "@/components/brand/BrandProvider";
import { doorsFor, type Door } from "@/lib/entrances";

const LAST = "aurum-last-door";
export const rememberDoor = (id: string, key = LAST) => {
  try {
    window.localStorage.setItem(key, id);
  } catch {}
};

/** The door last used on this browser, read after hydration. */
export function useLastDoor(key = LAST) {
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration
      setLast(window.localStorage.getItem(key));
    } catch {}
  }, [key]);
  return last;
}

/**
 * One choice in a list of doors: its name, who it is for, and an arrow. A door with an address is a link; one
 * without calls `onPick`, for a form that opens in the same card.
 */
export function DoorRow({ d, tag, onPick, storeKey }: { d: Door; tag?: string; onPick?: (d: Door) => void; storeKey?: string }) {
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
    <Link href={d.href} onClick={() => rememberDoor(d.id, storeKey)} className={cls}>
      {body}
    </Link>
  ) : (
    <button
      type="button"
      onClick={() => {
        rememberDoor(d.id, storeKey);
        onPick?.(d);
      }}
      className={cls}
    >
      {body}
    </button>
  );
}

/**
 * The first step of signing in on a firm's platform: where the person is going. The doors follow the solutions
 * the firm offers (see doorsFor). The team console opens its form here; every other door has its own address and
 * look. The last door used on this browser comes first.
 */
export function DoorChooser({ onTeam }: { onTeam: () => void }) {
  const { brand } = useBrand();
  const last = useLastDoor();
  const { main, direct } = doorsFor(brand);
  const lastDoor = [...main, ...direct].find((d) => d.id === last);
  const ordered = lastDoor ? [lastDoor, ...main.filter((d) => d.id !== lastDoor.id)] : main;
  const row = (d: Door, tag?: string) => <DoorRow key={d.id} d={d} tag={tag} onPick={onTeam} />;

  return (
    <div>
      <h2 className="font-serif text-[28px] leading-tight text-ink-900">Sign in</h2>
      <p className="mt-1.5 text-[13.5px] text-stone-500">Where would you like to go?</p>
      <nav aria-label="Where to sign in" className="mt-5">
        {ordered.map((d, i) => row(d, i === 0 && lastDoor ? "Last used" : undefined))}
      </nav>
      {direct.length > 0 && (
        <details className="group/more mt-4">
          <summary className="cursor-pointer list-none text-[12.5px] font-semibold text-stone-500 hover:text-ink-900 [&::-webkit-details-marker]:hidden">
            <span className="inline-block transition-transform group-open/more:rotate-90">›</span> Go straight to a solution
          </summary>
          <div className="mt-2">{direct.filter((d) => d.id !== lastDoor?.id).map((d) => row(d))}</div>
        </details>
      )}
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
