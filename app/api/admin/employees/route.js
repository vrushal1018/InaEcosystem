import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog, upsertEmployee } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => null);
  if (!body?.uniqueId || !body?.email || !body?.mobile || !body?.name) {
    return Response.json({ error: "uniqueId, name, email, and mobile are required" }, { status: 400 });
  }

  const saved = upsertEmployee(body);
  appendAuditLog({
    actor: session.uniqueId,
    action: "EMPLOYEE_UPSERT",
    detail: `${saved.uniqueId} (${saved.role}, active=${saved.active})`,
    ip: getClientIp(req),
  });

  return Response.json({ ok: true, employee: saved });
}
