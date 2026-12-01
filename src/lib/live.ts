"use client";

/**
 * Whether this visit works on the shared database or in this browser.
 *
 * Live when Supabase is configured, someone is signed in, they have a profile (an invited person with a role),
 * and the Compliance desk tables exist. Otherwise the platform keeps working as the demo, on this browser's copy.
 */
import { supabaseBrowser } from "@/lib/supabase/client";

export type LiveProfile = { userId: string; name: string; role: string; org: string | null };
export type Live = { mode: "live"; profile: LiveProfile } | { mode: "browser"; reason: string };

let pending: Promise<Live> | null = null;

export function liveSession(): Promise<Live> {
  pending ??= (async (): Promise<Live> => {
    const sb = supabaseBrowser();
    if (!sb) return { mode: "browser", reason: "No database connected" };
    const { data: u } = await sb.auth.getUser();
    if (!u.user) return { mode: "browser", reason: "Not signed in" };
    const { data: p } = await sb.from("profiles").select("full_name, role, org").eq("user_id", u.user.id).maybeSingle();
    if (!p) return { mode: "browser", reason: "Signed in without a role" };
    const { data: s } = await sb.rpc("platform_status");
    if (!(s as { compliance_desk?: boolean } | null)?.compliance_desk) return { mode: "browser", reason: "The Compliance desk update hasn't been run in the database" };
    return { mode: "live", profile: { userId: u.user.id, name: p.full_name as string, role: p.role as string, org: (p.org as string | null) ?? null } };
  })().catch(() => ({ mode: "browser", reason: "Couldn't reach the database" }) as Live);
  return pending;
}
