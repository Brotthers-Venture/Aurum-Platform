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

const LAST_EMAIL = "aurum-last-email";
/** The address last used to sign in on this browser, so the form can fill it in. */
export const rememberedEmail = () => {
  try {
    return window.localStorage.getItem(LAST_EMAIL) ?? "";
  } catch {
    return "";
  }
};
export const rememberEmail = (email: string | null) => {
  try {
    if (email) window.localStorage.setItem(LAST_EMAIL, email);
    else window.localStorage.removeItem(LAST_EMAIL);
  } catch {}
};

/** Email and password. Wrong address and wrong password get the same answer, so the form reveals nothing about who has access. */
export async function signInWithPassword(email: string, password: string) {
  const sb = supabaseBrowser();
  if (!sb) return { error: "Sign-in isn't connected yet." };
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (!error) return { error: null };
  if (error.status === 429) return { error: "Too many attempts. Wait a few minutes and try again." };
  if (/email not confirmed/i.test(error.message)) return { error: "This account hasn't been confirmed yet. Use the link in your invitation email first." };
  return { error: "That email and password don't match an account." };
}

/** Emails a link to set or reset the password; the link opens the page where the new password is chosen. */
export async function sendPasswordLink(email: string) {
  const sb = supabaseBrowser();
  if (!sb) return { error: "Sign-in isn't connected yet." };
  const back = new URL("/auth/callback", window.location.origin);
  back.searchParams.set("next", "/account/password");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: back.toString() });
  if (error?.status === 429) return { error: "Too many emails were sent in the last hour. Wait and try again, or ask your administrator." };
  if (error) return { error: "The link couldn't be sent. Try again in a minute." };
  return { error: null };
}
