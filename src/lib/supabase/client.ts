"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL, supabaseConfigured } from "./config";

let client: SupabaseClient | null = null;

/** The browser's Supabase client, or null in the demo (no project configured). */
export function supabaseBrowser(): SupabaseClient | null {
  if (!supabaseConfigured) return null;
  client ??= createBrowserClient(SUPABASE_URL, SUPABASE_KEY);
  return client;
}

/**
 * Sends a one-time sign-in link. Only people the firm has invited can sign in: no account is created here.
 * `next` is where the link lands after sign-in (a path on this site).
 */
export async function sendSignInLink(email: string, next: string) {
  const sb = supabaseBrowser();
  if (!sb) return { error: "Sign-in isn't connected yet." };
  const back = new URL("/auth/callback", window.location.origin);
  back.searchParams.set("next", next.startsWith("/") ? next : "/admin");
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: back.toString() } });
  // The same answer whether or not the address is known, so the form can't be used to find out who has access.
  if (error && !/signups not allowed|user not found/i.test(error.message)) return { error: "The link couldn't be sent. Try again in a minute." };
  return { error: null };
}
