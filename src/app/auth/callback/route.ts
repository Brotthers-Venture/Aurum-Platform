import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/** Where the emailed sign-in link lands: turns the one-time code into a session, then opens the page it was for. */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") ?? "/admin/pmo";
  // only paths on this site, never another address
  const safe = next.startsWith("/") && !next.startsWith("//") ? next : "/admin/pmo";
  const sb = await supabaseServer();
  if (sb && code) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safe, url.origin));
  }
  return NextResponse.redirect(new URL("/login?link=expired", url.origin));
}
