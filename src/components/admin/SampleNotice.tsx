"use client";

import { usePathname } from "next/navigation";
import { useDesk } from "@/lib/desk";

/** Screens that read and write the shared database. Everything else still shows the built-in sample data. */
const LIVE = [
  /^\/admin\/fund\/funds(\/[^/]+)?$/,
  /^\/admin\/fund\/investors$/,
  /^\/admin\/compliance/,
  /^\/admin\/pmo/,
  /^\/admin\/tenants/,
  /^\/admin\/people/,
  /^\/admin\/organization\//,
  /^\/admin\/fund\/gps(\/new)?$/,
  /^\/admin\/multi-family$/,
  /^\/admin\/database/,
  /^\/admin\/treasury/,
];

/**
 * Signed in to the database, a screen that still runs on sample data says so, so testing isn't mistaken for real records.
 */
export function SampleNotice() {
  const path = usePathname() ?? "";
  const mode = useDesk().mode;
  if (mode !== "live" || LIVE.some((r) => r.test(path))) return null;
  return (
    <div className="ws">
      <div
        role="note"
        className="fixed bottom-4 left-4 z-40 max-w-[320px] rounded-[10px] border border-d-line-strong bg-d-surface px-3.5 py-2 text-[12px] leading-snug text-d-text-2 shadow-[var(--d-pop)]"
      >
        <b className="font-semibold text-d-text">Sample data.</b> This screen isn&apos;t on the database yet: what you see is built-in sample data, and changes here aren&apos;t
        shared.
      </div>
    </div>
  );
}
