import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import {
  DIGILOCKER_DOCS,
  getDigiLockerConfig,
  listDigiLockerSubmissions,
  saveDigiLockerConfig,
  updateDigiLockerDecision,
} from "@/lib/digilocker";
import { renderInaEmail, sendMail } from "@/lib/mailer";

export const runtime = "nodejs";

export async function GET() {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });

  return Response.json({
    config: getDigiLockerConfig(),
    availableDocs: DIGILOCKER_DOCS,
    submissions: listDigiLockerSubmissions(),
  });
}

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const action = body?.action;

  if (action === "config") {
    const saved = saveDigiLockerConfig({
      requiredDocs: body.requiredDocs,
      minRequired: body.minRequired,
    });
    appendAuditLog({
      actor: session.uniqueId,
      action: "DIGILOCKER_CONFIG_UPDATED",
      detail: `Required: [${saved.requiredDocs.join(", ")}], min=${saved.minRequired}`,
      ip: getClientIp(req),
    });
    return Response.json({ ok: true, config: saved });
  }

  if (action === "decision") {
    const submissionId = String(body?.submissionId || "").trim();
    const decision = body?.decision; // verified | rejected | request_more
    const remarks = String(body?.remarks || "").trim();
    if (!submissionId || !["verified", "rejected", "request_more"].includes(decision)) {
      return Response.json({ error: "submissionId and valid decision required" }, { status: 400 });
    }

    const updated = await updateDigiLockerDecision(submissionId, {
      decision,
      remarks,
      adminId: session.uniqueId,
    });
    if (!updated) return Response.json({ error: "Submission not found" }, { status: 404 });

    appendAuditLog({
      actor: session.uniqueId,
      action: `DIGILOCKER_${decision.toUpperCase()}`,
      detail: `Submission ${submissionId} (${updated.slug}): ${remarks || decision}`,
      ip: getClientIp(req),
    });

    if (updated.clientEmail) {
      const origin = req.headers.get("origin") || "";
      const label =
        decision === "verified" ? "Verified" : decision === "rejected" ? "Rejected" : "Additional Documents Requested";
      await sendMail({
        to: updated.clientEmail,
        bcc: process.env.ISW_NOTIFY_EMAIL || undefined,
        subject: `DigiLocker Verification ${label} · Ina SpaceWorks`,
        text: `Dear ${updated.holderName || "Client"},\n\nYour DigiLocker document verification status is now: ${label}.\n${remarks ? `Remarks: ${remarks}\n` : ""}\n${decision === "request_more" && origin ? `Please reconnect DigiLocker here: ${origin}/p/${updated.slug}#accept\n` : ""}\nRegards,\nIna SpaceWorks`,
        html: renderInaEmail({
          badge: `DIGILOCKER · ${label.toUpperCase()}`,
          title: `Document verification: ${label}`,
          intro: `Dear ${updated.holderName || "Client"}, our team has reviewed your DigiLocker submission (${submissionId}).`,
          rows: [
            ["Status", label],
            ["Documents Shared", (updated.documents || []).map((d) => d.label).join(", ")],
            remarks ? ["Admin Remarks", remarks] : null,
          ],
          ctaLabel: decision === "request_more" && origin ? "Share Additional Documents via DigiLocker" : "",
          ctaUrl: decision === "request_more" && origin ? `${origin}/p/${updated.slug}#accept` : "",
        }),
      });
    }

    return Response.json({ ok: true, submission: updated });
  }

  return Response.json({ error: "Invalid action" }, { status: 400 });
}
