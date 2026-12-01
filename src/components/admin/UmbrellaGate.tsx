"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { useHexas } from "@/components/shell/useHexas";
import { useBrand } from "@/components/brand/BrandProvider";
import { IN_CONSTRUCTION, hexaOf, withinUmbrella } from "@/lib/hexa";

/**
 * A solution the firm's umbrella doesn't run has no page on its platform, even by address: a family-office tenant
 * reaching /admin/fund sees why, and the way back.
 */
export function UmbrellaGate({ children }: { children: ReactNode }) {
  const { brand } = useBrand();
  const path = usePathname();
  const h = hexaOf(path ?? "");
  const ok = withinUmbrella("all", brand.kind);
  const allowed = !h || ok === "all" || ok.includes(h.id);
  // Signed in: a room outside the person's own access isn't shown. Landing on Workflow without it (a CCO, say),
  // they go to the first room they do have.
  const { signedIn } = usePreviewRole();
  const { allow, list, member } = useHexas();
  const router = useRouter();
  const mine = !h || allow === "all" || (allow as string[]).includes(h.id);
  const first = list.find((x) => !IN_CONSTRUCTION.includes(x.id));
  const bounce = !!signedIn && member.id === signedIn.id && allowed && !mine && path === "/admin/pmo" && first;
  useEffect(() => {
    if (bounce && first) router.replace(first.href);
  }, [bounce, first, router]);
  if (allowed && (mine || !signedIn || member.id !== signedIn.id)) return <>{children}</>;
  if (allowed && !mine)
    return (
      <div className="ws flex min-h-screen items-center justify-center bg-d-bg p-8 text-center">
        <div className="max-w-[440px]">
          <h1 className="text-[20px] font-semibold text-d-text">{bounce ? "Opening your workspace…" : `${h!.name} isn't part of your access`}</h1>
          {!bounce && (
            <>
              <p className="mt-2 text-[13.5px] leading-relaxed text-d-text-2">Ask the platform administrator if you need it.</p>
              <Link
                href={first?.href ?? "/admin"}
                className="mt-6 inline-block rounded-[8px] border border-d-line px-4 py-2 text-[13px] font-semibold text-d-text hover:bg-d-raise"
              >
                Go to {first?.name ?? "the console"}
              </Link>
            </>
          )}
        </div>
      </div>
    );
  if (IN_CONSTRUCTION.includes(h!.id))
    return (
      <div className="ws flex min-h-screen items-center justify-center bg-d-bg p-8 text-center">
        <div className="max-w-[440px]">
          <h1 className="text-[20px] font-semibold text-d-text">{h!.name} is in construction</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-d-text-2">
            It isn&apos;t offered to clients or GPs yet. It stays on the hub as a preview of what&apos;s coming, and opens here when it&apos;s ready to be tested.
          </p>
          <Link href="/admin" className="mt-6 inline-block rounded-[8px] border border-d-line px-4 py-2 text-[13px] font-semibold text-d-text hover:bg-d-raise">
            Back to the console
          </Link>
        </div>
      </div>
    );
  return (
    <div className="ws flex min-h-screen items-center justify-center bg-d-bg p-8 text-center">
      <div className="max-w-[440px]">
        <h1 className="text-[20px] font-semibold text-d-text">
          {h!.name} isn&apos;t part of {brand.name}&apos;s platform
        </h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-d-text-2">
          {brand.name} runs the Multi-Family Office solution for its families, with its team rooms. Other solutions are run by the platform&apos;s own firm.
        </p>
        <Link href="/admin" className="mt-6 inline-block rounded-[8px] border border-d-line px-4 py-2 text-[13px] font-semibold text-d-text hover:bg-d-raise">
          Back to the console
        </Link>
      </div>
    </div>
  );
}
