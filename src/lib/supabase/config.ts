/**
 * Supabase settings. The URL and the publishable (anon) key are public by design: access is enforced by the
 * database's row-level security, not by keeping them secret. The service-role key is never read here and never
 * reaches the browser.
 *
 * When they are not set, the platform runs as the demo it has been: sample data and the preview sign-in.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);
