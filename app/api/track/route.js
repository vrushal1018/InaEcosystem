import { getClientIp } from "@/lib/auth";
import { appendProposalAuditEvent } from "@/lib/evidence";
import { sendMail, renderInaEmail } from "@/lib/mailer";
import { getProposalAsync } from "@/lib/proposals";
import { checkRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

export async function POST(req) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`track:${ip}`, { max: 20, windowMs: 60_000 });
  if (!rl.ok) return Response.json({ ok: false, error: "rate limited" }, { status: 429 });

  const body = await req.json().catch(() => null);
  const slug = String(body?.slug || "").trim();
  const event = body?.event === "worked" ? "worked" : body?.event === "read" ? "read" : "";
  if (!slug || !event) return Response.json({ error: "slug and valid event required" }, { status: 400 });

  const data = await getProposalAsync(slug);
  if (!data) return Response.json({ error: "unknown proposal" }, { status: 404 });

  const notifyTo = process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER;
  let mailStatus = "skipped";

  if (notifyTo) {
    const project = data.project?.title?.replace(/\.$/, "") || slug;
    const when = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    if (event === "read") {
      const res = await sendMail({
        to: notifyTo,
        subject: `Proposal Read: ${data.ref} R${data.rev} (${project})`,
        text: `Client ${data.client?.name || ""} opened the proposal link (/p/${slug}) at ${when}.`,
        html: renderInaEmail({
          badge: "CLIENT ACTIVITY · READ",
          subtitle: `${data.ref} Rev ${data.rev}`,
          title: `${project} opened by ${data.client?.name || "Client"}`,
          intro: "Your client just opened and viewed the online proposal.",
          rows: [
            ["Client", data.client?.name || "—"],
            ["Project", project],
            ["Opened at", when],
            ["Link", `/p/${slug}`],
          ],
        }),
      });
      mailStatus = res.status;
    } else if (event === "worked") {
      const totalStr = body?.totals?.works != null ? `₹${Math.round(body.totals.works).toLocaleString("en-IN")}` : "";
      const res = await sendMail({
        to: notifyTo,
        subject: `Proposal Updated by Client: ${data.ref} R${data.rev} (${project})${totalStr ? ` · ${totalStr}` : ""}`,
        text: `Client ${data.client?.name || ""} interacted with / updated selections on /p/${slug}.\n\n${body.summary || ""}`,
        html: renderInaEmail({
          badge: "CLIENT ACTIVITY · UPDATED",
          subtitle: `${data.ref} Rev ${data.rev}`,
          title: `${data.client?.name || "Client"} updated ${project}`,
          intro: "The client modified items, favored vendor pricing, or entered custom prices on the interactive sheet.",
          highlight: totalStr ? `Works as selected: ${totalStr}` : "",
          rows: [
            ["Client", data.client?.name || "—"],
            ["Project", project],
            ["Updated at", when],
          ],
          summaryBlock: body.summary || "",
        }),
      });
      mailStatus = res.status;
    }
  }

  await appendProposalAuditEvent({
    slug,
    ref: data.ref,
    rev: data.rev,
    action: event === "read" ? "CLIENT_OPENED_PROPOSAL" : "CLIENT_UPDATED_PRICING",
    actor: data.client?.email || data.client?.name || "client",
    ip,
    userAgent: req.headers.get("user-agent") || "unknown",
    detail: `/p/${slug} (${event}, mail=${mailStatus})`,
    metadata: { event, mailStatus },
  });

  return Response.json({ ok: true, event, mailStatus });
}
