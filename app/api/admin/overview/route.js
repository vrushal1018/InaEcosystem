import { getCurrentSession } from "@/lib/auth";
import { listAcceptances, listAuditLogs, listEmployees, listSessions } from "@/lib/db";
import { getProposal, listProposals } from "@/lib/proposals";

export const runtime = "nodejs";

export async function GET() {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Forbidden: Admin role required" }, { status: 403 });

  const proposals = listProposals().map((slug) => {
    const p = getProposal(slug);
    return {
      slug,
      ref: p?.ref,
      rev: p?.rev,
      date: p?.date,
      client: p?.client?.name,
      title: p?.project?.title,
      contractValue: p?.money?.contractValue,
    };
  });

  return Response.json({
    employees: listEmployees(),
    sessions: listSessions(),
    auditLogs: listAuditLogs(),
    acceptances: listAcceptances(),
    proposals,
  });
}
