"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Menu, Moon, Search, Sun, X } from "lucide-react";
import { cx } from "@/components/ui";
import { AurumMark } from "@/components/brand/Logo";
import { HexGlyph } from "@/components/shell/HexaRoom";
import { BankingMark, ChainMark, FamilyMark } from "@/components/shell/SolutionIcons";
import { useTheme } from "@/components/shell/ThemeProvider";
import { WEALTH_OPEN_EVENT } from "@/components/wealth/WealthPlatform";
import { WEALTH_PAGES, type WealthPageId } from "@/components/wealth/ui";
import { FIRM } from "@/lib/firm-colors";
import type { Brand } from "@/lib/brand";
import type { Family } from "@/lib/wealth";

export type PortalView = "wealth" | "overview" | "documents" | "banking" | "membership" | "shares" | "onboarding" | "messages";
export type PortalRoom = { id: PortalView; label: string; badge?: number };

const RAIL_KEY = "aurum-portal-rail-v1";

/**
 * The family's portal frame, built like the firm's console: the mark and search on top, the family's rooms on
 * the left, the page on the right. Obsidian by default, Platinum on request; the serving firm's brand throughout.
 */
export function FamilyShell({
  brand,
  tenant,
  person,
  org,
  family,
  rooms,
  view,
  onView,
  wealthPage,
  onWealthPage,
  rm,
  alerts,
  children,
}: {
  brand: Brand;
  tenant: boolean;
  person: string;
  org: string;
  family?: Family;
  rooms: PortalRoom[];
  view: PortalView;
  onView: (v: PortalView) => void;
  wealthPage: WealthPageId;
  onWealthPage: (p: WealthPageId) => void;
  rm?: { name: string; title: string };
  alerts: { id: string; text: string; go: () => void }[];
  children: ReactNode;
}) {
  const [rail, setRail] = useState(false);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the reader's choice after hydration
      setRail(window.localStorage.getItem(RAIL_KEY) === "1");
    } catch {}
  }, []);
  const toggleRail = () => {
    setRail((r) => {
      try {
        window.localStorage.setItem(RAIL_KEY, r ? "0" : "1");
      } catch {}
      return !r;
    });
  };
  const go = (v: PortalView, p?: WealthPageId) => {
    onView(v);
    if (p) onWealthPage(p);
    setDrawer(false);
  };

  const nav = (compact: boolean) => (
    <RoomList rooms={rooms} view={view} wealthPage={wealthPage} go={go} compact={compact} hasWealth={!!family} rm={rm} onMessage={() => go("messages")} />
  );

  return (
    <div className="flex h-dvh flex-col bg-d-bg">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-d-line bg-d-chrome px-3 sm:px-4">
        <button aria-label="Open the menu" onClick={() => setDrawer(true)} className="rounded-[7px] p-1.5 text-d-text-2 hover:bg-d-raise hover:text-d-text md:hidden">
          <Menu size={18} />
        </button>
        <span className={cx("flex items-center gap-3", !rail && "md:w-[228px]")}>
          {tenant ? (
            <span className="leading-none">
              <span className="block font-serif text-[18px] text-d-text">{brand.name}</span>
              <span className="mt-0.5 block text-[10.5px] text-d-text-3">{brand.tagline}</span>
            </span>
          ) : (
            <>
              <AurumMark size={26} />
              <span className={cx("leading-tight max-sm:hidden", rail && "md:hidden")}>
                <span className="block text-[13px] font-semibold text-d-text">{family?.name ?? org}</span>
                <span className="block text-[11px] text-d-text-3">Client portal</span>
              </span>
            </>
          )}
        </span>
        <PortalSearch family={family} rooms={rooms} go={go} />
        <div className="ml-auto flex items-center gap-1">
          <Notifications alerts={alerts} />
          <AccountMenu person={person} org={org} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className={cx("hidden shrink-0 flex-col border-r border-d-line bg-d-chrome transition-[width] duration-200 ease-out md:flex", rail ? "w-[60px]" : "w-[252px]")}>
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">{nav(rail)}</div>
          <button
            onClick={toggleRail}
            aria-label={rail ? "Expand the menu" : "Collapse the menu"}
            className="flex h-10 shrink-0 items-center gap-2 border-t border-d-line px-5 text-[12px] text-d-text-3 hover:text-d-text"
          >
            {rail ? <ChevronsRight size={15} /> : <ChevronsLeft size={15} />}
            {!rail && "Collapse"}
          </button>
        </aside>
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1280px] px-8 py-8 max-sm:px-4 max-sm:py-5">{children}</div>
        </main>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button aria-label="Close the menu" onClick={() => setDrawer(false)} className="absolute inset-0 bg-black/40" />
          <div className="absolute inset-y-0 left-0 flex w-[280px] flex-col border-r border-d-line bg-d-chrome">
            <div className="flex h-14 items-center justify-between border-b border-d-line px-4">
              <span className="text-[13px] font-semibold text-d-text">{family?.name ?? org}</span>
              <button aria-label="Close the menu" onClick={() => setDrawer(false)} className="rounded-[7px] p-1.5 text-d-text-2 hover:bg-d-raise">
                <X size={17} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{nav(false)}</div>
          </div>
        </div>
      )}
    </div>
  );
}

const ICON: Record<PortalView, (active: boolean) => ReactNode> = {
  wealth: () => <FamilyMark size={18} />,
  overview: () => <FamilyMark size={18} />,
  banking: () => <BankingMark size={18} />,
  shares: () => <ChainMark size={18} />,
  documents: (a) => <HexGlyph color={FIRM.dataroom} size={15} active={a} />,
  onboarding: (a) => <HexGlyph color={FIRM.compliance} size={15} active={a} />,
  messages: (a) => <HexGlyph color={FIRM.communication} size={15} active={a} />,
  membership: (a) => <HexGlyph color={FIRM.billing} size={15} active={a} />,
};

function RoomList({
  rooms,
  view,
  wealthPage,
  go,
  compact,
  hasWealth,
  rm,
  onMessage,
}: {
  rooms: PortalRoom[];
  view: PortalView;
  wealthPage: WealthPageId;
  go: (v: PortalView, p?: WealthPageId) => void;
  compact: boolean;
  hasWealth: boolean;
  rm?: { name: string; title: string };
  onMessage: () => void;
}) {
  const main = rooms.filter((r) => r.id !== "onboarding" && r.id !== "messages");
  const service = rooms.filter((r) => r.id === "onboarding" || r.id === "messages");
  const row = (r: PortalRoom) => {
    const active = view === r.id;
    return (
      <div key={r.id}>
        <button
          onClick={() => go(r.id, r.id === "wealth" ? "overview" : undefined)}
          title={compact ? r.label : undefined}
          aria-current={active && (r.id !== "wealth" || wealthPage === "overview") ? "page" : undefined}
          className={cx(
            "relative flex h-9 w-full items-center gap-3 rounded-[8px] text-left text-[13px] transition-colors",
            compact ? "justify-center" : "px-3",
            active ? "bg-d-raise font-semibold text-d-text" : "text-d-text-2 hover:bg-d-raise hover:text-d-text",
          )}
        >
          {active && <span aria-hidden className="absolute -left-2 top-2 bottom-2 w-[2px] rounded-full" style={{ background: "var(--tenant-accent)" }} />}
          <span className={cx("flex w-[18px] justify-center", active ? "text-d-text" : "text-d-text-3")}>{ICON[r.id](active)}</span>
          {!compact && <span className="flex-1 truncate">{r.label}</span>}
          {!!r.badge && (
            <span
              className={cx(
                "rounded-full text-[10.5px] font-semibold tabular-nums",
                compact ? "absolute right-1.5 top-1 h-[7px] w-[7px] overflow-hidden text-transparent" : "min-w-[18px] px-1.5 py-px text-center",
              )}
              style={{ background: "var(--tenant-accent)", color: compact ? "transparent" : "var(--tenant-accent-ink)" }}
            >
              {r.badge}
            </span>
          )}
        </button>
        {r.id === "wealth" && active && hasWealth && !compact && (
          <div className="mb-1 ml-[21px] mt-0.5 border-l border-d-line pl-3">
            {WEALTH_PAGES.map((p) => (
              <button
                key={p.id}
                onClick={() => go("wealth", p.id)}
                aria-current={wealthPage === p.id ? "page" : undefined}
                className={cx(
                  "block h-8 w-full rounded-[7px] px-2.5 text-left text-[12.5px] transition-colors",
                  wealthPage === p.id ? "bg-d-raise font-semibold text-d-text" : "text-d-text-3 hover:text-d-text",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };
  return (
    <nav className={cx("flex min-h-full flex-col py-3", compact ? "px-2" : "px-3")}>
      <div className="space-y-0.5">{main.map(row)}</div>
      {service.length > 0 && <div className="mt-3 space-y-0.5 border-t border-d-line pt-3">{service.map(row)}</div>}
      {rm && !compact && (
        <div className="mt-auto pt-6">
          <div className="rounded-[10px] border border-d-line bg-d-surface p-3">
            <div className="text-[11px] text-d-text-3">Your family office</div>
            <div className="mt-2 flex items-center gap-2.5">
              <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11.5px] font-semibold"
                style={{ background: "var(--d-accent-soft)", color: "var(--d-text)" }}
              >
                {initials(rm.name)}
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[12.5px] font-semibold text-d-text">{rm.name}</span>
                <span className="block truncate text-[11px] text-d-text-3">{rm.title}</span>
              </span>
            </div>
            <button onClick={onMessage} className="mt-3 h-8 w-full rounded-[7px] border border-d-line text-[12px] font-semibold text-d-text hover:bg-d-raise">
              Message {rm.name.split(" ")[0]}
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}

const initials = (n: string) =>
  n
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");

/** Find a holding, a company in the structure or a page. */
function PortalSearch({ family, rooms, go }: { family?: Family; rooms: PortalRoom[]; go: (v: PortalView, p?: WealthPageId) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", away);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("mousedown", away);
    };
  }, []);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const out: { id: string; label: string; note: string; run: () => void }[] = [];
    for (const r of rooms) if (r.label.toLowerCase().includes(s)) out.push({ id: "r" + r.id, label: r.label, note: "Page", run: () => go(r.id) });
    if (family) {
      for (const p of WEALTH_PAGES) if (p.label.toLowerCase().includes(s)) out.push({ id: "p" + p.id, label: p.label, note: "Wealth", run: () => go("wealth", p.id) });
      for (const a of family.assets)
        if (`${a.name} ${a.cls} ${a.custodian ?? ""}`.toLowerCase().includes(s))
          out.push({
            id: "a" + a.id,
            label: a.name,
            note: a.cls,
            run: () => {
              go("wealth", "explorer");
              // the drawer belongs to the wealth platform, which mounts with the page
              window.setTimeout(() => window.dispatchEvent(new CustomEvent(WEALTH_OPEN_EVENT, { detail: a.id })), 0);
            },
          });
      for (const e of family.entities)
        if (e.name.toLowerCase().includes(s)) out.push({ id: "e" + e.id, label: e.name, note: `${e.kind} · Structure`, run: () => go("wealth", "structure") });
    }
    return out.slice(0, 8);
  }, [q, family, rooms, go]);
  const pick = (i: number) => {
    hits[i]?.run();
    setQ("");
    setOpen(false);
    input.current?.blur();
  };
  return (
    <div ref={box} className="relative mx-auto w-full max-w-[520px] max-sm:hidden">
      <label className="flex h-9 items-center gap-2.5 rounded-full border border-d-line bg-d-surface px-3.5 text-d-text-3 focus-within:border-d-line-strong">
        <Search size={15} className="shrink-0" />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setAt((i) => Math.min(i + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setAt((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") pick(at);
            else if (e.key === "Escape") {
              setOpen(false);
              input.current?.blur();
            }
          }}
          placeholder={family ? "Search holdings, companies and pages" : "Search pages"}
          aria-label="Search"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-d-text placeholder:text-d-text-3 focus:outline-none"
        />
        <kbd className="hidden rounded-[5px] border border-d-line px-1.5 text-[10.5px] text-d-text-3 lg:block">Ctrl K</kbd>
      </label>
      {open && q.trim() && (
        <div className="absolute inset-x-0 top-11 z-40 origin-top overflow-hidden rounded-[10px] border border-d-line bg-d-surface shadow-[var(--d-pop)]">
          {hits.length ? (
            hits.map((h, i) => (
              <button
                key={h.id}
                onMouseEnter={() => setAt(i)}
                onClick={() => pick(i)}
                className={cx("flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-[13px]", i === at ? "bg-d-raise text-d-text" : "text-d-text-2")}
              >
                <span className="truncate">{h.label}</span>
                <span className="shrink-0 text-[11.5px] text-d-text-3">{h.note}</span>
              </button>
            ))
          ) : (
            <div className="px-3.5 py-3 text-[12.5px] text-d-text-3">Nothing matches “{q.trim()}”.</div>
          )}
        </div>
      )}
    </div>
  );
}

function Notifications({ alerts }: { alerts: { id: string; text: string; go: () => void }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${alerts.length ? `, ${alerts.length}` : ""}`}
        aria-expanded={open}
        className="relative rounded-full p-2 text-d-text-2 hover:bg-d-raise hover:text-d-text"
      >
        <Bell size={17} />
        {alerts.length > 0 && (
          <span
            className="absolute right-0.5 top-0.5 min-w-[16px] rounded-full px-1 text-center text-[10px] font-semibold leading-4 tabular-nums"
            style={{ background: "var(--tenant-accent)", color: "var(--tenant-accent-ink)" }}
          >
            {alerts.length}
          </span>
        )}
      </button>
      {open && (
        <>
          <button aria-hidden tabIndex={-1} className="fixed inset-0 z-30 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-11 z-40 w-[320px] origin-top-right overflow-hidden rounded-[10px] border border-d-line bg-d-surface shadow-[var(--d-pop)]">
            <div className="border-b border-d-line px-4 py-2.5 text-[12.5px] font-semibold text-d-text">For your attention</div>
            {alerts.length ? (
              alerts.map((a) => (
                <button
                  key={a.id}
                  onClick={() => {
                    a.go();
                    setOpen(false);
                  }}
                  className="block w-full border-b border-d-line-soft px-4 py-2.5 text-left text-[12.5px] text-d-text-2 last:border-0 hover:bg-d-raise hover:text-d-text"
                >
                  {a.text}
                </button>
              ))
            ) : (
              <div className="px-4 py-4 text-[12.5px] text-d-text-3">Nothing needs you right now.</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function AccountMenu({ person, org }: { person: string; org: string }) {
  const [open, setOpen] = useState(false);
  const { theme, setPref } = useTheme();
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account"
        className="ml-1 flex h-9 w-9 items-center justify-center rounded-full border border-d-line bg-d-surface text-[12px] font-semibold text-d-text hover:border-d-line-strong"
      >
        {initials(person)}
      </button>
      {open && (
        <>
          <button aria-hidden tabIndex={-1} className="fixed inset-0 z-30 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-11 z-40 w-[260px] origin-top-right overflow-hidden rounded-[10px] border border-d-line bg-d-surface shadow-[var(--d-pop)]">
            <div className="border-b border-d-line px-4 py-3">
              <div className="text-[13px] font-semibold text-d-text">{person}</div>
              <div className="text-[11.5px] text-d-text-3">{org}</div>
            </div>
            <div className="border-b border-d-line px-4 py-3">
              <div className="mb-2 text-[11.5px] text-d-text-3">Appearance</div>
              <div className="grid grid-cols-2 gap-1 rounded-[8px] border border-d-line p-0.5">
                {(
                  [
                    ["dark", "Obsidian", Moon],
                    ["light", "Platinum", Sun],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    onClick={() => setPref(id)}
                    aria-pressed={theme === id}
                    className={cx(
                      "flex h-7 items-center justify-center gap-1.5 rounded-[6px] text-[12px]",
                      theme === id ? "bg-d-raise font-semibold text-d-text" : "text-d-text-3 hover:text-d-text",
                    )}
                  >
                    <Icon size={13} /> {label}
                  </button>
                ))}
              </div>
            </div>
            <Link href="/login" className="flex items-center gap-2 px-4 py-2.5 text-[12.5px] text-d-text-2 hover:bg-d-raise hover:text-d-text">
              <LogOut size={14} /> Sign out
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
