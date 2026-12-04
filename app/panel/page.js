import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth";
import { getProposalAsync, listProposalsAsync } from "@/lib/proposals";
import ISWPanel from "@/components/ISWPanel";

export const dynamic = "force-dynamic";

export default async function PanelPage() {
  const session = getCurrentSession();
  if (!session) redirect("/login");

  const slugs = await listProposalsAsync();
  const existingProposals = await Promise.all(
    slugs.map(async (slug) => {
      const p = await getProposalAsync(slug);
      const pendingReworks = (p?.reworkHistory || []).filter((r) => r.status === "pending").length;
      return {
        slug,
        ref: p?.ref,
        rev: p?.rev,
        client: p?.client?.name,
        title: p?.project?.title,
        pendingReworks,
        totalReworks: (p?.reworkHistory || []).length,
      };
    })
  );

  const integrations = {
    outlookGraph: Boolean(process.env.M365_TENANT_ID && process.env.M365_CLIENT_ID && process.env.M365_CLIENT_SECRET),
    outlookSmtp: Boolean(/office365|outlook/i.test(process.env.SMTP_HOST || "") && process.env.SMTP_USER && process.env.SMTP_PASS),
    gmailSmtp: Boolean(/gmail/i.test(process.env.SMTP_HOST || "") && process.env.SMTP_USER && process.env.SMTP_PASS),
    mailSender: process.env.M365_SENDER || process.env.SMTP_USER || "",
    copilot: Boolean((process.env.COPILOT_ENDPOINT || process.env.AZURE_OPENAI_ENDPOINT) && (process.env.COPILOT_API_KEY || process.env.AZURE_OPENAI_API_KEY)),
    gemini: Boolean(process.env.GEMINI_API_KEY),
    whatsapp: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
  };

  return <ISWPanel user={session} existingProposals={existingProposals} integrations={integrations} />;
}
