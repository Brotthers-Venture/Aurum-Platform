"use client";

import Link from "next/link";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { PARTY_LABEL } from "@/lib/parties";

/**
 * Shown across the console while it is being previewed as someone outside the firm. Such a person sees almost
 * nothing here, so the notice says why and offers the way back.
 */
export function PreviewNotice() {
  const { member, setPerson } = usePreviewRole();
  // the firm's staff and a tenant's staff both work in the console
  if (member.party === "employee" || member.party === "tenant") return null;
  const portal = member.party === "client" ? "/client" : member.party === "gp" ? `/gp/${member.org}` : member.party === "lp" ? "/investor" : null;
  // its own theme scope: the notice sits outside the console's frame
  return (
    <div className="ws">
      <div
        role="status"
        className="fixed inset-x-0 bottom-4 z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] flex-wrap items-center gap-x-4 gap-y-2 rounded-full border border-d-line-strong bg-d-surface px-4 py-2 text-[12.5px] text-d-text-2 shadow-[var(--d-pop)]"
      >
        <span>
          Previewing as <b className="font-semibold text-d-text">{member.name}</b> ({PARTY_LABEL[member.party]}). The firm&apos;s console is hidden from them.
        </span>
        {portal && (
          <Link href={portal} className="font-semibold text-d-text underline-offset-4 hover:underline">
            Open their portal
          </Link>
        )}
        <button onClick={() => setPerson("luiza")} className="rounded-full px-3 py-1 font-semibold text-d-text hover:bg-d-raise" style={{ background: "var(--d-accent-soft)" }}>
          Back to the firm view
        </button>
      </div>
    </div>
  );
}
