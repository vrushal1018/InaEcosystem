import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog, revokeSession } from "@/lib/db";

export const runtime = "nodejs";

export async function DELETE(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const tokenId = searchParams.get("tokenId");
  if (!tokenId) return Response.json({ error: "tokenId required" }, { status: 400 });

  const ok = revokeSession(tokenId);
  if (ok) {
    appendAuditLog({
      actor: session.uniqueId,
      action: "TOKEN_REVOKED",
      detail: `Admin revoked session ${tokenId}`,
      ip: getClientIp(req),
    });
  }
  return Response.json({ ok });
}
