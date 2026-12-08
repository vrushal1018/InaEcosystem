import fs from "fs/promises";
import path from "path";
import { getProposalAsync } from "@/lib/proposals";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { sendMail, sendWhatsAppDocument, renderInaEmail } from "@/lib/mailer";
import { getWritableDataDir } from "@/lib/storage";
import { isSupabaseConfigured, sbUpsert, sbUploadFile } from "@/lib/supabase";
import { getDigiLockerAttachmentBuffers, getDigiLockerConfig, getDigiLockerSubmission, validateSubmittedDocs } from "@/lib/digilocker";

export const runtime = "nodejs";

// Records an acceptance and sends the accepted copy (PDF built in the browser)
// to the client by company email and WhatsApp, with a copy to ISW.
export async function POST(req) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`accept:${ip}`, { max: 8, windowMs: 60_000 });
  if (!rl.ok) return Response.json({ error: "Too many submissions. Please try again shortly." }, { status: 429 });

  const body = await req.json().catch(() => null);
  if (!body || !body.acceptance || !body.slug) return Response.json({ error: "bad request" }, { status: 400 });
  const data = await getProposalAsync(body.slug);
  if (!data) return Response.json({ error: "unknown proposal" }, { status: 404 });
  const a = body.acceptance;
  if (!/^\+91[6-9]\d{9}$/.test(a.mobile || "") || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email || "")) return Response.json({ error: "invalid contact" }, { status: 400 });

  // Verify DigiLocker 2-of-3 document submission
  const dlSubId = String(body.digilockerSubmissionId || "").trim();
  const dlSub = dlSubId ? await getDigiLockerSubmission(dlSubId) : null;
  const dlCfg = getDigiLockerConfig();
  const dlCheck = dlSub ? validateSubmittedDocs(dlSub.documents || [], dlCfg) : { ok: false };
  if (!dlSub || !dlCheck.ok) {
    return Response.json(
      { error: `DigiLocker verification required: at least ${dlCfg.minRequired} of ${dlCfg.requiredDocs.length} documents must be authorized.` },
      { status: 400 }
    );
  }
  const dlAttachments = await getDigiLockerAttachmentBuffers(dlSubId);
  const pdf = body.pdfBase64 ? Buffer.from(body.pdfBase64, "base64") : null;
  if (pdf && pdf.length > 8 * 1024 * 1024) return Response.json({ error: "pdf too large" }, { status: 413 });
  const id = `${body.slug}-${Date.now()}`;
  const filename = `ISW_Proposal_${body.slug}_Accepted.pdf`;
  const result = { id, saved: "skipped", email: "skipped", whatsapp: "skipped" };

  try {
    const dir = getWritableDataDir("acceptances");
    await fs.mkdir(dir, { recursive: true });
    const accRecord = { id, ref: data.ref, rev: data.rev, receivedAt: new Date().toISOString(), ...body, pdfBase64: undefined };
    await fs.writeFile(path.join(dir, id + ".json"), JSON.stringify(accRecord, null, 1));
    if (pdf) await fs.writeFile(path.join(dir, id + ".pdf"), pdf);

    if (isSupabaseConfigured()) {
      const pdfPath = pdf ? `acceptances/${id}.pdf` : null;
      if (pdf) await sbUploadFile(pdfPath, pdf, "application/pdf");
      await sbUpsert(
        "isw_acceptances",
        {
          id,
          slug: body.slug,
          ref: data.ref,
          rev: data.rev,
          client_name: a.name,
          client_email: a.email,
          client_mobile: a.mobile,
          works_total: body.totals?.works ?? null,
          summary: body.summary || "",
          pdf_path: pdfPath,
          data: accRecord,
          received_at: accRecord.receivedAt,
        },
        "id"
      );
    }
    result.saved = "ok";
  } catch (e) { result.saved = "failed: " + e.message; }

  const notifyTo = process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER;
  const projectTitle = data.project.title.replace(/\.$/, "");
  const subject = `Your accepted proposal · ${projectTitle} · ${data.ref} R${data.rev}`;
  const text = `Dear ${a.name},\n\nThank you for accepting our proposal for ${a.address}. Your accepted copy, on Ina SpaceWorks letterhead, is attached.\n\nWe will be in touch shortly about the next steps.\n\nIna SpaceWorks\n${data.company.phone} · ${data.company.email}`;
  const worksStr = body.totals?.works != null ? `₹${Math.round(body.totals.works).toLocaleString("en-IN")}` : "";

  const clientHtml = renderInaEmail({
    badge: "PROPOSAL ACCEPTED",
    subtitle: `${data.ref} Rev ${data.rev}`,
    title: `Thank you, ${a.name}`,
    intro: `We have received your acceptance for ${projectTitle}. Your signed accepted copy on Ina SpaceWorks letterhead is attached to this email.`,
    highlight: worksStr ? `Accepted Works: ${worksStr}` : "",
    rows: [
      ["Project", projectTitle],
      ["Site Address", a.address],
      ["Accepted On", a.acceptedAt],
      ["Mobile", a.mobile],
      ["Email", a.email],
    ],
    summaryBlock: body.summary || "",
  });

  const m1 = await sendMail({ to: a.email, bcc: notifyTo, subject, text, html: clientHtml, attachments: pdf ? [{ filename, content: pdf }] : [] });
  if (notifyTo) {
    const adminHtml = renderInaEmail({
      badge: "NEW ACCEPTANCE · ISW ALERT",
      subtitle: `${data.ref} Rev ${data.rev}`,
      title: `${a.name} accepted ${projectTitle}`,
      intro: "A client has formally accepted the proposal online. The accepted PDF and DigiLocker-verified documents are attached.",
      highlight: worksStr ? `Accepted Works: ${worksStr}` : "",
      rows: [
        ["Client", a.name],
        ["Mobile", a.mobile],
        ["Email", a.email],
        ["Site Address", a.address],
        ["DigiLocker Ref", `${dlSub.id} (${(dlSub.documents || []).map((d) => d.label).join(", ")})`],
        a.pin ? ["Map Pin", `https://www.google.com/maps?q=${a.pin.lat},${a.pin.lng}`] : null,
        ["Accepted On", a.acceptedAt],
      ],
      summaryBlock: body.summary || "",
    });
    const adminAttachments = [
      ...(pdf ? [{ filename, content: pdf }] : []),
      ...dlAttachments.map((d) => ({ filename: d.filename, content: d.content })),
    ];
    await sendMail({
      to: notifyTo,
      subject: `Accepted: ${data.ref} R${data.rev} by ${a.name}`,
      text: `${a.name}\n${a.mobile} · ${a.email}\n${a.address}\nDigiLocker: ${dlSub.id} (${(dlSub.documents || []).map((d) => d.label).join(", ")})${a.pin ? `\nPin: https://www.google.com/maps?q=${a.pin.lat},${a.pin.lng}` : ""}\nAccepted ${a.acceptedAt}\n\n${body.summary}`,
      html: adminHtml,
      attachments: adminAttachments,
    });
  }
  result.email = m1.status;

  if (pdf) {
    const w1 = await sendWhatsAppDocument({ to: a.mobile, filename, pdfBuffer: pdf, bodyParams: [a.name, data.project.title.replace(/\.$/, "")] });
    if (w1.status === "sent" && process.env.ISW_WHATSAPP) {
      await sendWhatsAppDocument({ to: process.env.ISW_WHATSAPP, filename, pdfBuffer: pdf, bodyParams: [a.name, data.project.title.replace(/\.$/, "")] });
    }
    result.whatsapp = w1.status;
  }

  appendAuditLog({
    actor: a.email,
    action: "PROPOSAL_ACCEPTED",
    detail: `Slug ${body.slug} accepted by ${a.name} (email=${result.email}, wa=${result.whatsapp})`,
    ip,
  });

  return Response.json(result);
}
