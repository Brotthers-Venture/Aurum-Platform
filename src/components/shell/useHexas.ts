"use client";

import { useEffect, useState } from "react";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { GRANTS_EVENT, allowedFor, hexasFrom, readInvites, withinUmbrella, type Invitation } from "@/lib/hexa";
import { useBrand } from "@/components/brand/BrandProvider";

/** The current person's hexagons — party defaults plus live invitations — kept in step with any change. */
export function useHexas() {
  const { member } = usePreviewRole();
  const { brand } = useBrand();
  const [invites, setInvites] = useState<Invitation[] | undefined>(undefined);
  useEffect(() => {
    const read = () => setInvites(readInvites());
    read();
    window.addEventListener(GRANTS_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(GRANTS_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  // a person's own access, within what the firm's umbrella runs (a family-office tenant: Multi-Family Office only)
  const allow = withinUmbrella(allowedFor(member, invites), brand.kind);
  return { allow, list: hexasFrom(allow), member };
}
