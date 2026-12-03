import { supabaseServer } from "@/lib/supabase/server";
import { emailReady, firmName, sendMail } from "@/lib/email-server";

/**
 * POST /api/email/test
 * Sends a test email to the signed-in staff member's own address, to check that sending works end to end.
 */
export async function POST() {
  const sb = await supabaseServer();
  if (!sb) return Response.json({ error: "No database connected." }, { status: 503 });
  const { data: u } = await sb.auth.getUser();
  if (!u.user?.email) return Response.json({ error: "Sign in first." }, { status: 401 });
  const { data: staff } = await sb.rpc("is_staff");
  if (!staff) return Response.json({ error: "Only the firm's team can send a test email." }, { status: 403 });
  if (!emailReady()) return Response.json({ error: "Email isn't set up yet: the sending key is missing in Vercel." }, { status: 503 });
  const r = await sendMail({
    kind: "test",
    to: u.user.email,
    subject: `Test email from ${firmName}`,
    body: [
      "This is a test from the platform. If you can read it, email sending is working.",
      "Check that it arrived in your inbox rather than spam, and that the sender shows correctly.",
    ],
    facts: [
      ["Sent to", u.user.email],
      ["Sent at", new Date().toUTCString()],
    ],
    sentBy: u.user.id,
  });
  return r.ok ? Response.json({ sent: true, to: u.user.email }) : Response.json({ error: r.error }, { status: 502 });
}
