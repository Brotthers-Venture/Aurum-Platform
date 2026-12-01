"use client";

/**
 * Organisations on the shared database: GPs, multi-family office tenants and clients, created by onboarding in the
 * console. And the people screen: who has an account, and who each person is on the platform.
 */
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { AURUM, type Brand } from "@/lib/brand";

export type OrgKind = "gp" | "tenant" | "client";
export type OrgBrand = { primary?: string; secondary?: string; logo?: string; logoDark?: string; hero?: string; tagline?: string; headline?: string; text?: string };
export type Org = {
  id: string;
  kind: OrgKind;
  name: string;
  legal_name: string;
  entity_type: string;
  jurisdiction: string;
  tenant_id: string | null;
  brand: OrgBrand;
  details: Record<string, unknown>;
  status: "Onboarding" | "Live" | "Paused";
  created_at: string;
};

export async function listOrgs(kind?: OrgKind): Promise<Org[]> {
  const sb = supabaseBrowser();
  if (!sb) return [];
  let q = sb.from("organizations").select("*").order("name");
  if (kind) q = q.eq("kind", kind);
  const { data } = await q;
  return (data ?? []) as Org[];
}

export async function getOrg(id: string): Promise<Org | null> {
  const sb = supabaseBrowser();
  if (!sb) return null;
  const { data } = await sb.from("organizations").select("*").eq("id", id).maybeSingle();
  return (data as Org | null) ?? null;
}

export async function createOrg(o: Omit<Org, "created_at" | "status"> & { status?: Org["status"] }): Promise<string | null> {
  const sb = supabaseBrowser();
  if (!sb) return "No database connected";
  const { error } = await sb.from("organizations").insert(o);
  if (error) return /duplicate key/.test(error.message) ? `The address name "${o.id}" is already taken. Choose another.` : error.message;
  return null;
}

export async function updateOrg(id: string, patch: Partial<Org>): Promise<string | null> {
  const { error } = await supabaseBrowser()!.from("organizations").update(patch).eq("id", id);
  return error?.message ?? null;
}

/** Hook: the organisations of a kind, reloaded when `version` changes. */
export function useOrgs(enabled: boolean, kind?: OrgKind, version = 0) {
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    void listOrgs(kind).then((o) => on && setOrgs(o));
    return () => {
      on = false;
    };
  }, [enabled, kind, version]);
  return orgs;
}

/** A tenant's brand for its console and its clients' portal, from what was entered at onboarding. */
export function brandFromOrg(o: Org): Brand {
  const ink = o.brand.primary ?? AURUM.colors.ink;
  const accent = o.brand.secondary ?? AURUM.colors.accent;
  return {
    ...AURUM,
    id: o.id,
    name: o.name,
    legalName: o.legal_name || o.name,
    tagline: o.brand.tagline ?? (o.kind === "tenant" ? "Multi-Family Office" : ""),
    domain: "",
    supportEmail: "",
    city: o.jurisdiction,
    logo: o.brand.logo,
    logoLight: o.brand.logoDark,
    colors: { ...AURUM.colors, ink, accent, metal: accent },
    login: { ...AURUM.login, eyebrow: o.name, headline: o.brand.headline ?? AURUM.login.headline, text: o.brand.text ?? AURUM.login.text },
    legal: { ...AURUM.legal, footer: o.legal_name || o.name },
    kind: o.kind === "tenant" ? "mfo" : "firm",
  };
}

/** Reads a picked image as a data URL, so it can be stored with the organisation. */
export function readImage(f: File, maxKb = 400): Promise<string> {
  return new Promise((resolve, reject) => {
    if (f.size > maxKb * 1024) return reject(new Error(`Use an image under ${maxKb} KB`));
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Couldn't read the file"));
    r.readAsDataURL(f);
  });
}

/* ───────────────────────── people ───────────────────────── */

export type Person = {
  user_id: string;
  email: string;
  created_at: string;
  full_name: string | null;
  role: string | null;
  party: string | null;
  org: string | null;
  tenant_id: string | null;
  investor_id: string | null;
  hexas: string[] | null;
  title: string | null;
};

export async function listPeople(): Promise<{ people: Person[]; error?: string }> {
  const { data, error } = await supabaseBrowser()!.rpc("admin_people");
  return { people: (data ?? []) as Person[], error: error?.message };
}

export async function setPerson(p: {
  user_id: string;
  name: string;
  role: string;
  party: string;
  org: string;
  tenant?: string;
  investor?: string;
  hexas?: string[] | null;
  title?: string;
}): Promise<string | null> {
  const { error } = await supabaseBrowser()!.rpc("admin_set_person", {
    p_user: p.user_id,
    p_name: p.name,
    p_role: p.role,
    p_party: p.party,
    p_org: p.org,
    p_tenant: p.tenant ?? null,
    p_investor: p.investor ?? null,
    p_hexas: p.hexas?.length ? p.hexas : null,
    p_title: p.title ?? null,
  });
  return error?.message ?? null;
}
