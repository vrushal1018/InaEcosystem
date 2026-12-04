import { getCurrentSession } from "@/lib/auth";
import { listAcceptances, listAuditLogs, listEmployees, listSessions } from "@/lib/db";
import { getProposalAsync, listProposalsAsync } from "@/lib/proposals";
import { isSupabaseConfigured, sbSelect } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET() {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Forbidden: Admin role required" }, { status: 403 });

  const slugs = await listProposalsAsync();
  const proposals = await Promise.all(
    slugs.map(async (slug) => {
      const p = await getProposalAsync(slug);
      return {
        slug,
        ref: p?.ref,
        rev: p?.rev,
        date: p?.date,
        client: p?.client?.name,
        title: p?.project?.title,
        contractValue: p?.money?.contractValue,
        reworkCount: (p?.reworkHistory || []).length,
        pendingReworks: (p?.reworkHistory || []).filter((r) => r.status === "pending").length,
      };
    })
  );

  let acceptances = listAcceptances();
  if (isSupabaseConfigured()) {
    const sbAcc = await sbSelect("isw_acceptances", "select=data&order=received_at.desc&limit=100");
    if (Array.isArray(sbAcc) && sbAcc.length) {
      const map = new Map();
      sbAcc.forEach((r) => r?.data?.id && map.set(r.data.id, r.data));
      acceptances.forEach((a) => a?.id && !map.has(a.id) && map.set(a.id, a));
      acceptances = [...map.values()].sort((a, b) => (b.receivedAt || "").localeCompare(a.receivedAt || ""));
    }
  }

  return Response.json({
    employees: listEmployees(),
    sessions: listSessions(),
    auditLogs: listAuditLogs(),
    acceptances,
    proposals,
  });
}
