import "server-only";
import { AURUM } from "@/lib/brand";
import { adminDb } from "@/lib/billing-server";

/**
 * Email from the platform, sent through Resend (https://resend.com) with its HTTP API: no package, the key stays on
 * the server (RESEND_API_KEY). Every message is written to email_log, sent or not, so the firm keeps a record of
 * what went to whom.
 *
 * Sender: EMAIL_FROM_ADDRESS (default notices@portal.<domain>), shown as "<who it's on behalf of> via <firm>".
 */

const FIRM = process.env.PLATFORM_NAME || AURUM.legalName;
const FROM_ADDRESS = process.env.EMAIL_FROM_ADDRESS || `notices@portal.${AURUM.domain}`;

export const emailReady = () => !!process.env.RESEND_API_KEY;

export type Mail = {
  kind: string;
  to: string;
  subject: string;
  /** Who the email is from, as the reader knows them (a GP, or the firm itself). */
  onBehalfOf?: string;
  replyTo?: string;
  /** Paragraphs of plain text; a line starting with "• " becomes a list item. */
  body: string[];
  /** One action, shown as a button and as a plain link. */
  action?: { label: string; url: string };
  /** Label / value rows, e.g. a reference and an amount. */
  facts?: [string, string][];
  org?: string | null;
  object?: { type: string; id: string };
  sentBy?: string | null;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A plain, institutional layout that reads well in every mail program, light or dark. */
function render(m: Mail) {
  const who = m.onBehalfOf || FIRM;
  const paras = m.body
    .map((p) =>
      p.startsWith("• ") ? `<li style="margin:0 0 6px">${esc(p.slice(2))}</li>` : `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1f2733">${esc(p)}</p>`,
    )
    .join("")
    .replace(/(<li[^>]*>.*?<\/li>)+/g, (l) => `<ul style="margin:0 0 14px;padding-left:20px;font-size:15px;line-height:1.55;color:#1f2733">${l}</ul>`);
  const facts = m.facts?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:4px 0 18px;border-top:1px solid #e3e0d9">${m.facts
        .map(
          ([k, v]) =>
            `<tr><td style="padding:9px 0;border-bottom:1px solid #e3e0d9;font-size:13px;color:#6b6f76">${esc(k)}</td><td style="padding:9px 0;border-bottom:1px solid #e3e0d9;font-size:14px;color:#1f2733;text-align:right;font-variant-numeric:tabular-nums">${esc(v)}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const action = m.action
    ? `<p style="margin:6px 0 22px"><a href="${esc(m.action.url)}" style="display:inline-block;background:#1f2a44;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 18px;border-radius:8px">${esc(m.action.label)}</a></p><p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:#6b6f76">Or copy this link into your browser:<br><a href="${esc(m.action.url)}" style="color:#1f2a44;word-break:break-all">${esc(m.action.url)}</a></p>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f3f1ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f1ec;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e0d9;border-radius:10px">
<tr><td style="padding:22px 28px;border-bottom:1px solid #e3e0d9;font-family:Georgia,'Times New Roman',serif;font-size:18px;color:#1f2a44">${esc(who)}</td></tr>
<tr><td style="padding:26px 28px 10px;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif">${paras}${facts}${action}</td></tr>
<tr><td style="padding:16px 28px 22px;border-top:1px solid #e3e0d9;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11.5px;line-height:1.5;color:#8a8d93">Sent by ${esc(FIRM)}${m.onBehalfOf ? ` on behalf of ${esc(m.onBehalfOf)}` : ""}. If this wasn't meant for you, please tell the sender and delete it.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    who,
    "",
    ...m.body,
    "",
    ...(m.facts ?? []).map(([k, v]) => `${k}: ${v}`),
    ...(m.action ? ["", `${m.action.label}: ${m.action.url}`] : []),
    "",
    `Sent by ${FIRM}${m.onBehalfOf ? ` on behalf of ${m.onBehalfOf}` : ""}.`,
  ].join("\n");
  return { html, text };
}

/** Sends one email and records it. Never throws: returns whether it went, so the caller's own work isn't undone. */
export async function sendMail(m: Mail): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  let ok = false;
  let error: string | undefined;
  let providerId: string | undefined;
  if (!key) error = "Email isn't set up yet: the sending key is missing in Vercel.";
  else if (!/^\S+@\S+\.\S+$/.test(m.to)) error = "That isn't a valid email address.";
  else {
    const { html, text } = render(m);
    try {
      const res = await fetch(`${process.env.RESEND_API_URL || "https://api.resend.com"}/emails`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: `${(m.onBehalfOf ? `${m.onBehalfOf} via ${FIRM}` : FIRM).replace(/["<>]/g, "")} <${FROM_ADDRESS}>`,
          to: [m.to],
          subject: m.subject,
          html,
          text,
          reply_to: m.replyTo,
          tags: [{ name: "kind", value: m.kind.replace(/[^a-zA-Z0-9_-]/g, "_") }],
        }),
      });
      const j = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      ok = res.ok && !!j.id;
      providerId = j.id;
      if (!ok) error = j.message ?? `The email service answered ${res.status}.`;
    } catch (e) {
      error = (e as Error).message;
    }
  }
  try {
    await adminDb()
      .from("email_log")
      .insert({
        kind: m.kind,
        to_address: m.to,
        subject: m.subject,
        org: m.org ?? null,
        object_type: m.object?.type ?? null,
        object_id: m.object?.id ?? null,
        status: ok ? "sent" : "failed",
        provider_id: providerId ?? null,
        error: error ?? null,
        sent_by: m.sentBy ?? null,
      });
  } catch {
    /* the record is best-effort; sending matters more */
  }
  return ok ? { ok } : { ok, error };
}

export const firmName = FIRM;

/** The address the firm's own team is told at (new requests, failed payments), if one is set. */
export const teamInbox = () => process.env.TEAM_NOTIFY_EMAIL || null;

/** A client organisation's contact email, as recorded when it was onboarded. */
export async function orgEmail(org: string | null | undefined): Promise<{ email: string | null; name: string | null }> {
  if (!org) return { email: null, name: null };
  const { data } = await adminDb().from("organizations").select("name, details").eq("id", org).maybeSingle();
  const d = (data?.details ?? {}) as { contactEmail?: string; email?: string };
  return { email: d.contactEmail || d.email || null, name: (data?.name as string) ?? null };
}

export const usd = (n: number, c = "usd") => new Intl.NumberFormat("en-US", { style: "currency", currency: c.toUpperCase() }).format(Number(n));
