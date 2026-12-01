"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { can, roleById, type Permission, type RoleId } from "@/lib/access";
import { MEMBERS, PARTY_LABEL, TENANTS, memberById, roleOf, type Member, type PartyType } from "@/lib/parties";
import { gps } from "@/lib/gps";
import { PRESETS } from "@/lib/brand";
import type { HexaId } from "@/lib/hexa";
import { liveSession, type LiveProfile } from "@/lib/live";
import { useBrand } from "@/components/brand/BrandProvider";
import { brandFromOrg, getOrg } from "@/lib/orgs-store";

type Ctx = {
  role: RoleId;
  setRole: (r: RoleId) => void;
  /** the person the platform is shown as — the signed-in person, or whom the administrator previews */
  member: Member;
  setPerson: (id: string) => void;
  user: { name: string; title: string };
  can: (p: Permission) => boolean;
  /** signed in to the shared database: who they really are (null in the demo) */
  signedIn: Member | null;
  /** whether "Preview as" is offered: the demo, or the platform administrator */
  canPreview: boolean;
};

const PreviewRoleContext = createContext<Ctx | null>(null);
const KEY = "aurum-preview-person";
/** Pass to setPerson to stop previewing and be yourself again. */
export const SELF = "self";

const ROLE_OF: Record<string, RoleId | undefined> = {
  staff_admin: "platform_admin",
  staff_compliance: "compliance_officer",
  staff_accounting: "fund_accountant",
  staff_operations: "fund_services_head",
  gp_signatory: "gp_principal",
  investor_signatory: "investor_signatory",
  investor_viewer: "investor_viewer",
};
const PARTY_OF = (role: string): PartyType =>
  role.startsWith("staff_") ? "employee" : role.startsWith("gp_") ? "gp" : role.startsWith("investor_") ? "lp" : role.startsWith("tenant_") ? "tenant" : "client";

/** The signed-in person as the platform knows them, from their profile. */
function memberFromProfile(p: LiveProfile): Member {
  const party = p.party ?? PARTY_OF(p.role);
  const org = p.org ?? (party === "employee" ? "aurum" : "");
  const known = MEMBERS.find((m) => m.email.toLowerCase() === p.email.toLowerCase()) ?? MEMBERS.find((m) => m.name === p.name && m.org === org);
  const orgName =
    party === "employee" ? "Aurum" : (TENANTS.find((t) => t.id === org)?.name ?? gps.find((g) => g.id === org)?.name ?? MEMBERS.find((m) => m.org === org)?.orgName ?? org);
  return {
    id: known?.id ?? `u-${p.userId}`,
    name: p.name,
    email: p.email,
    title: p.title ?? known?.title ?? PARTY_LABEL[party],
    party,
    org,
    orgName,
    role: ROLE_OF[p.role],
    hexas: p.hexas?.length ? (p.hexas as HexaId[]) : undefined,
    tenantId: p.tenantId ?? undefined,
    investorId: p.investorId ?? undefined,
    orgAdmin: known?.orgAdmin,
  };
}

/**
 * Who the platform is shown as. Signed in to the shared database, that is the person's own profile; only the platform
 * administrator can still preview others. In the demo (no database), anyone can be previewed.
 */
export function PreviewRoleProvider({ children }: { children: ReactNode }) {
  const [personId, setPersonId] = useState("luiza");
  const [signedIn, setSignedIn] = useState<Member | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const { preview } = useBrand();
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v && memberById(v)) setPersonId(v);
    } catch {
      /* no storage */
    }
    void liveSession().then((s) => {
      if (s.mode !== "live") return;
      const m = memberFromProfile(s.profile);
      setSignedIn(m);
      // A multi-family office's people and its families see the platform in the tenant's brand: a sample tenant's preset,
      // or the brand entered when the tenant was onboarded.
      const tenantId = m.party === "tenant" ? m.org : m.tenantId;
      const tenant = TENANTS.find((t) => t.id === tenantId);
      const b = tenant && PRESETS.find((x) => x.id === tenant.brandPreset);
      if (b) preview(b);
      else if (tenantId)
        void getOrg(tenantId).then((o) => {
          if (o) preview(brandFromOrg(o));
        });
      // The organisation's own name, when it was created on the platform.
      if (m.org && m.org === m.orgName)
        void getOrg(m.org).then((o) => {
          if (o) setSignedIn((cur) => (cur ? { ...cur, orgName: o.name } : cur));
        });
    });
  }, [preview]);

  const admin = signedIn?.role === "platform_admin";
  const canPreview = !signedIn || admin;
  const setPerson = (id: string) => {
    if (signedIn) {
      if (admin) setPreviewing(id === SELF || id === "luiza" ? null : id);
      return;
    }
    const next = id === SELF ? "luiza" : id;
    setPersonId(next);
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* no storage */
    }
  };
  const member: Member = signedIn ? ((previewing ? memberById(previewing) : undefined) ?? signedIn) : (memberById(personId) ?? memberById("luiza")!);
  const role = roleOf(member);
  const setRole = (r: RoleId) => {
    const m = MEMBERS.find((x) => x.role === r) ?? MEMBERS.find((x) => roleOf(x) === r);
    if (m) setPerson(m.id);
  };
  const title = member.party === "employee" ? (member.title && signedIn === member ? member.title : roleById(role).name) : `${PARTY_LABEL[member.party]} · ${member.orgName}`;
  return (
    <PreviewRoleContext.Provider value={{ role, setRole, member, setPerson, user: { name: member.name, title }, can: (p) => can(role, p), signedIn, canPreview }}>
      {children}
    </PreviewRoleContext.Provider>
  );
}

export function usePreviewRole() {
  const ctx = useContext(PreviewRoleContext);
  if (!ctx) throw new Error("usePreviewRole outside provider");
  return ctx;
}
