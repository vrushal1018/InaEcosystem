import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { listAcceptanceCertificates, verifyProposalAuditChain } from "@/lib/evidence";

export const runtime = "nodejs";

export async function GET(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Forbidden: Admin role required" }, { status: 403 });

  const ip = getClientIp(req);
  const { searchParams } = new URL(req.url);
  const slug = String(searchParams.get("slug") || "").trim();

  appendAuditLog({
    actor: session.uniqueId,
    action: "ADMIN_VIEWED_EVIDENCE",
    detail: slug ? `Viewed tamper-evident chain for /p/${slug}` : "Viewed Acceptance Evidence Certificates dashboard",
    ip,
  });

  if (slug) {
    const chain = await verifyProposalAuditChain(slug);
    return Response.json({ ok: true, chain });
  }

  const certificates = listAcceptanceCertificates();
  const verifications = await Promise.all(
    [...new Set(certificates.map((c) => c.proposalSlug).filter(Boolean))].map((s) => verifyProposalAuditChain(s))
  );

  return Response.json({
    ok: true,
    readOnly: true,
    certificates,
    chainVerifications: Object.fromEntries(verifications.map((v) => [v.slug, { valid: v.valid, totalEvents: v.totalEvents, headHash: v.headHash, brokenAtSeq: v.brokenAtSeq }])),
  });
}

async function blockAdminMutation(req, method) {
  const session = getCurrentSession();
  const ip = getClientIp(req);
  appendAuditLog({
    actor: session?.uniqueId || "unknown",
    action: "ADMIN_MODIFICATION_BLOCKED",
    detail: `Blocked ${method} attempt on immutable acceptance/audit evidence store`,
    ip,
  });
  return Response.json(
    { error: "Forbidden: Acceptance records and tamper-evident audit trails are append-only and cannot be edited or deleted by administrators." },
    { status: 403 }
  );
}

export async function POST(req) { return blockAdminMutation(req, "POST"); }
export async function PUT(req) { return blockAdminMutation(req, "PUT"); }
export async function PATCH(req) { return blockAdminMutation(req, "PATCH"); }
export async function DELETE(req) { return blockAdminMutation(req, "DELETE"); }
