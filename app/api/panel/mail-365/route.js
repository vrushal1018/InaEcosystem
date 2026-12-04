import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { buildEmlDraft, isSmtpConfigured, renderInaEmail, sendMail } from "@/lib/mailer";

export const runtime = "nodejs";

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const to = String(body?.to || "").trim();
  const subject = String(body?.subject || "Ina SpaceWorks · Proposal").trim();
  const text = String(body?.text || "").trim();
  const mode = body?.mode || "send"; // send | eml

  if (mode === "eml") {
    const eml = buildEmlDraft({ from: session.email, to, subject, text });
    appendAuditLog({
      actor: session.uniqueId,
      action: "M365_EML_GENERATED",
      detail: `Generated own-device 365 Outlook .eml draft for ${to || "(no recipient)"}`,
      ip: getClientIp(req),
    });
    return new Response(eml, {
      headers: {
        "Content-Type": "message/rfc822",
        "Content-Disposition": 'attachment; filename="ISW_Proposal_365_Draft.eml"',
      },
    });
  }

  if (!to) return Response.json({ error: "Recipient email is required" }, { status: 400 });

  const res = await sendMail({
    to,
    bcc: process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER,
    subject,
    text,
    html: renderInaEmail({
      badge: "INA SPACEWORKS · PROPOSAL",
      title: subject,
      summaryBlock: text,
    }),
  });
  appendAuditLog({
    actor: session.uniqueId,
    action: "M365_MAIL_SEND",
    detail: `Mail to ${to}: ${res.status}`,
    ip: getClientIp(req),
  });

  return Response.json({
    ok: res.status === "sent",
    smtpConfigured: isSmtpConfigured(),
    ...res,
  });
}
