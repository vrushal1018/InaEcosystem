import nodemailer from "nodemailer";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Renders an Ina SpaceWorks branded HTML email (#F4F2EE warm white, #111111 ink, #2495D3 Ina blue).
 */
export function renderInaEmail({
  badge = "INA SPACEWORKS",
  title = "",
  subtitle = "",
  intro = "",
  highlight = "",
  rows = [],
  summaryBlock = "",
  ctaLabel = "",
  ctaUrl = "",
  footerNote = "Ina SpaceWorks · Design, Build, Manage, Care · +91 9156 802 555 · evolve@inaspaceworks.com",
} = {}) {
  const rowsHtml = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-collapse:collapse;border:1px solid #e2ddd5;border-radius:8px;overflow:hidden;">
        ${rows
          .filter(Boolean)
          .map(
            ([k, v]) => `<tr>
              <td style="padding:9px 12px;border-bottom:1px solid #ece8e1;font-size:12px;color:#6b6b6b;width:36%;background:#faf8f5;">${esc(k)}</td>
              <td style="padding:9px 12px;border-bottom:1px solid #ece8e1;font-size:13px;color:#111111;font-weight:500;">${esc(v)}</td>
            </tr>`
          )
          .join("")}
      </table>`
    : "";

  const highlightHtml = highlight
    ? `<div style="margin:16px 0;padding:14px 16px;background:#eaf5fc;border-left:4px solid #2495D3;border-radius:6px;font-size:18px;font-weight:700;letter-spacing:2px;color:#0e4f75;">${esc(highlight)}</div>`
    : "";

  const summaryHtml = summaryBlock
    ? `<div style="margin:16px 0;padding:12px 14px;background:#faf8f5;border:1px solid #e2ddd5;border-radius:8px;font-size:12.5px;line-height:1.55;color:#222222;white-space:pre-wrap;">${esc(summaryBlock)}</div>`
    : "";

  const ctaHtml =
    ctaLabel && ctaUrl
      ? `<div style="margin:22px 0 8px;">
          <a href="${esc(ctaUrl)}" style="display:inline-block;background:#2495D3;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:11px 22px;border-radius:8px;">${esc(ctaLabel)}</a>
        </div>`
      : "";

  return `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#F4F2EE;font-family:'Poppins',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#111111;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F2EE;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e2ddd5;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background:#111111;padding:18px 24px;border-bottom:4px solid #2495D3;">
              <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#2495D3;font-weight:700;">${esc(badge)}</div>
              <div style="font-size:20px;font-weight:600;color:#ffffff;margin-top:4px;">Ina SpaceWorks</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              ${subtitle ? `<div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#2495D3;font-weight:600;margin-bottom:4px;">${esc(subtitle)}</div>` : ""}
              ${title ? `<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#111111;font-weight:600;">${esc(title)}</h1>` : ""}
              ${intro ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#333333;">${esc(intro)}</p>` : ""}
              ${highlightHtml}
              ${rowsHtml}
              ${summaryHtml}
              ${ctaHtml}
            </td>
          </tr>
          <tr>
            <td style="background:#faf8f5;padding:14px 24px;border-top:1px solid #ece8e1;font-size:11.5px;color:#6b6b6b;">
              ${esc(footerNote)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function isGraphConfigured() {
  return Boolean(process.env.M365_TENANT_ID && process.env.M365_CLIENT_ID && process.env.M365_CLIENT_SECRET);
}

export function isSmtpConfigured() {
  return isGraphConfigured() || Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

async function sendViaMicrosoftGraph({ to, bcc, subject, text, html, attachments }) {
  const tenant = process.env.M365_TENANT_ID;
  const clientId = process.env.M365_CLIENT_ID;
  const clientSecret = process.env.M365_CLIENT_SECRET;
  const sender = process.env.M365_SENDER || process.env.SMTP_USER || "evolve@inaspaceworks.com";

  const tokenRes = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
  });
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || `Graph token HTTP ${tokenRes.status}`);
  }

  const splitAddrs = (val) =>
    String(val || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((address) => ({ emailAddress: { address } }));

  const mailPayload = {
    message: {
      subject,
      body: { contentType: html ? "HTML" : "Text", content: html || text || "" },
      toRecipients: splitAddrs(to),
      bccRecipients: bcc ? splitAddrs(bcc) : [],
      attachments: (attachments || []).map((a) => ({
        "@odata.type": "#microsoft.graph.fileAttachment",
        name: a.filename || "attachment.pdf",
        contentType: "application/pdf",
        contentBytes: Buffer.isBuffer(a.content) ? a.content.toString("base64") : Buffer.from(a.content || "").toString("base64"),
      })),
    },
    saveToSentItems: true,
  };

  const sendRes = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tokenJson.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(mailPayload),
  });
  if (!sendRes.ok) {
    const errText = await sendRes.text().catch(() => "");
    throw new Error(`Graph sendMail HTTP ${sendRes.status}: ${errText.slice(0, 180)}`);
  }
  return { status: "sent", provider: "microsoft-graph" };
}

export async function sendMail({ to, bcc, subject, text, html, attachments }) {
  if (isGraphConfigured()) {
    try {
      return await sendViaMicrosoftGraph({ to, bcc, subject, text, html, attachments });
    } catch (e) {
      console.error("graph mailer error:", e);
      return { status: "failed", reason: e.message };
    }
  }
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return { status: "skipped", reason: "Mail not configured (set M365 Graph credentials or SMTP_PASS)" };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transporter.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to,
      bcc,
      subject,
      text,
      html,
      attachments: attachments || [],
    });
    return { status: "sent" };
  } catch (e) {
    console.error("mailer error:", e);
    return { status: "failed", reason: e.message };
  }
}

export async function sendWhatsAppDocument({ to, filename, pdfBuffer, bodyParams = [] }) {
  const tok = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!tok || !phoneId) {
    return { status: "skipped", reason: "WhatsApp Cloud API not configured" };
  }
  try {
    const G = `https://graph.facebook.com/v20.0/${phoneId}`;
    let mediaId = null;
    if (pdfBuffer) {
      const fd = new FormData();
      fd.append("messaging_product", "whatsapp");
      fd.append("type", "application/pdf");
      fd.append("file", new Blob([pdfBuffer], { type: "application/pdf" }), filename || "proposal.pdf");
      const up = await fetch(G + "/media", {
        method: "POST",
        headers: { Authorization: "Bearer " + tok },
        body: fd,
      }).then((r) => r.json());
      if (!up.id) throw new Error(JSON.stringify(up));
      mediaId = up.id;
    }

    const components = [];
    if (mediaId) {
      components.push({
        type: "header",
        parameters: [{ type: "document", document: { id: mediaId, filename: filename || "proposal.pdf" } }],
      });
    }
    if (bodyParams.length) {
      components.push({
        type: "body",
        parameters: bodyParams.map((t) => ({ type: "text", text: String(t) })),
      });
    }

    const res = await fetch(G + "/messages", {
      method: "POST",
      headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: String(to).replace("+", ""),
        type: "template",
        template: {
          name: process.env.WHATSAPP_TEMPLATE_NAME || "proposal_accepted",
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
          components,
        },
      }),
    }).then((r) => r.json());

    if (res.error) throw new Error(JSON.stringify(res.error));
    return { status: "sent", id: res.messages?.[0]?.id };
  } catch (e) {
    console.error("whatsapp error:", e);
    return { status: "failed", reason: e.message };
  }
}

export function buildEmlDraft({ from, to, subject, text }) {
  return [
    `From: ${from || "evolve@inaspaceworks.com"}`,
    `To: ${to || ""}`,
    `Subject: ${subject || "Ina SpaceWorks Proposal"}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "X-Unsent: 1",
    "",
    text || "",
  ].join("\r\n");
}
