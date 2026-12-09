import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getClientIp } from "@/lib/auth";
import { appendProposalAuditEvent } from "@/lib/evidence";
import { renderInaEmail, sendMail } from "@/lib/mailer";
import { getProposalAsync, saveProposalAsync } from "@/lib/proposals";
import { checkRateLimit } from "@/lib/rateLimit";
import { getWritableDataDir } from "@/lib/storage";
import { isSupabaseConfigured, sbUploadFile } from "@/lib/supabase";

export const runtime = "nodejs";

export async function POST(req) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`rework:${ip}`, { max: 12, windowMs: 60_000 });
  if (!rl.ok) return Response.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });

  const body = await req.json().catch(() => null);
  const slug = String(body?.slug || "").trim();
  if (!slug) return Response.json({ error: "slug is required" }, { status: 400 });

  const data = await getProposalAsync(slug);
  if (!data) return Response.json({ error: "Proposal not found" }, { status: 404 });

  const reworkId = `rw-${crypto.randomBytes(3).toString("hex")}`;
  const now = new Date().toISOString();
  const pdf = body.pdfBase64 ? Buffer.from(body.pdfBase64, "base64") : null;
  if (pdf && pdf.length > 8 * 1024 * 1024) {
    return Response.json({ error: "Comparison PDF too large" }, { status: 413 });
  }
  if (pdf) {
    try {
      const rwDir = getWritableDataDir("reworks");
      await fs.mkdir(rwDir, { recursive: true });
      await fs.writeFile(path.join(rwDir, `${reworkId}.pdf`), pdf);
      if (isSupabaseConfigured()) {
        await sbUploadFile(`reworks/${reworkId}.pdf`, pdf, "application/pdf");
      }
    } catch {
      // Non-fatal
    }
  }
  const record = {
    id: reworkId,
    rev: String(body.rev || data.rev || "1"),
    requestedAt: now,
    clientName: data.client?.name || "Client",
    clientEmail: data.client?.email || "",
    note: String(body.note || "").trim(),
    clientWorksTotal: body.totals?.works ?? null,
    clientState: body.state || null,
    summary: String(body.summary || "").trim(),
    status: "pending",
  };

  const reworkHistory = Array.isArray(data.reworkHistory) ? [...data.reworkHistory] : [];
  reworkHistory.unshift(record);

  await saveProposalAsync({
    ...data,
    reworkHistory,
    lastReworkAt: now,
  });

  const notifyTo = process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER;
  const project = data.project?.title?.replace(/\.$/, "") || slug;
  const worksStr = record.clientWorksTotal != null ? `₹${Math.round(record.clientWorksTotal).toLocaleString("en-IN")}` : "—";
  const origin = req.headers.get("origin") || "";
  const previewLink = origin ? `${origin}/p/${slug}?preview=1` : `/p/${slug}?preview=1`;

  let mailStatus = "skipped";
  if (notifyTo) {
    const res = await sendMail({
      to: notifyTo,
      subject: `Rework Requested: ${data.ref} R${record.rev} by ${record.clientName} (${worksStr})`,
      text: `Client ${record.clientName} requested a price rework on ${data.ref} R${record.rev} (${project}).\n\nClient Note:\n${record.note || "(No note)"}\n\nClient Suggested Total: ${worksStr}\n\n${record.summary}\n\nReview & issue next revision: ${previewLink}`,
      html: renderInaEmail({
        badge: "CLIENT ACTIVITY · REWORK REQUESTED",
        subtitle: `${data.ref} Rev ${record.rev} · ${reworkId}`,
        title: `${record.clientName} requested a price rework`,
        intro: `The client has suggested updated prices and/or left a note for ${project}. Review their figures and issue an updated revision.`,
        highlight: `Client Target Works: ${worksStr}`,
        rows: [
          ["Client", record.clientName],
          ["Project", project],
          ["Revision", `Rev ${record.rev}`],
          ["Client Note", record.note || "(No textual note)"],
        ],
        summaryBlock: record.summary || "",
        ctaLabel: "Review & Issue Rework Revision",
        ctaUrl: previewLink,
      }),
      attachments: pdf ? [{ filename: `ISW_Rework_Comparison_${slug}_${reworkId}.pdf`, content: pdf }] : [],
    });
    mailStatus = res.status;
  }

  await appendProposalAuditEvent({
    slug,
    ref: data.ref,
    rev: record.rev,
    action: "PROPOSAL_REWORK_REQUESTED",
    actor: record.clientEmail || record.clientName,
    ip,
    userAgent: req.headers.get("user-agent") || "unknown",
    detail: `/p/${slug} R${record.rev} (${reworkId}, total=${worksStr}, mail=${mailStatus})`,
    metadata: { reworkId, clientWorksTotal: record.clientWorksTotal, hasComparisonPdf: Boolean(pdf) },
  });

  return Response.json({ ok: true, reworkId, mailStatus });
}
