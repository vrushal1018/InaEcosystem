import { NextResponse } from "next/server";
import { appendAuditLog, revokeSession } from "@/lib/db";
import { getClientIp, getCurrentSession, SESSION_COOKIE } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req) {
  const session = getCurrentSession();
  if (session) {
    revokeSession(session.tokenId);
    appendAuditLog({
      actor: session.uniqueId,
      action: "LOGOUT",
      detail: `Revoked token ${session.tokenId}`,
      ip: getClientIp(req),
    });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
