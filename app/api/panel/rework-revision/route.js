import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendProposalAuditEvent, computeProposalSha256 } from "@/lib/evidence";
import { renderInaEmail, sendMail, sendWhatsAppDocument } from "@/lib/mailer";
import { getProposalAsync, saveProposalAsync } from "@/lib/proposals";

export const runtime = "nodejs";

/**
 * Issues a new revision (Rev +1) for a client rework request:
 * - Archives the current revision into revisionHistory[]
 * - Applies client's suggested prices (or custom line overrides) into lines[]
 * - Marks pending rework requests as resolved
 * - Optionally notifies the client via email & WhatsApp on the same link (/p/<slug>)
 */
export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const slug = String(body?.slug || "").trim();
  const reworkId = String(body?.reworkId || "").trim();
  const mode = body?.mode === "draft" ? "draft" : "publish";
  if (!slug) return Response.json({ error: "slug is required" }, { status: 400 });

  const data = await getProposalAsync(slug);
  if (!data) return Response.json({ error: "Proposal not found" }, { status: 404 });

  const oldRev = String(data.rev || "1");
  const nextRev = String((Number(oldRev) || 1) + 1);

  // Archive current revision snapshot
  const revisionHistory = Array.isArray(data.revisionHistory) ? [...data.revisionHistory] : [];
  revisionHistory.push({
    rev: oldRev,
    date: data.date,
    contractValue: data.money?.contractValue,
    linesCount: (data.lines || []).length,
    archivedAt: new Date().toISOString(),
  });

  let nextLines = (data.lines || []).map((l) => [...l]);

  // Apply client's suggested prices from the rework request if requested
  const targetRework = (data.reworkHistory || []).find((r) => (reworkId ? r.id === reworkId : r.status === "pending"));
  if (body.applyClientPrices && targetRework?.clientState) {
    const cs = targetRework.clientState;
    nextLines = nextLines.map((l, i) => {
      const updated = [...l];
      if (cs.inc && cs.inc[i] === false) {
        updated[4] = 0;
        updated[6] = 0;
      } else if (cs.price && cs.price[i] != null) {
        const qty = Number(updated[6] || updated[4] || 1);
        const newRate = qty > 0 ? Math.round((Number(cs.price[i]) / qty) * 100) / 100 : Number(cs.price[i]);
        updated[5] = newRate;
        updated[7] = newRate;
      }
      return updated;
    });
  }

  // Or apply manual line overrides [{ index, include, amount, qty, rate }]
  if (Array.isArray(body.lineOverrides)) {
    for (const ov of body.lineOverrides) {
      if (nextLines[ov.index]) {
        if (ov.include === false) {
          nextLines[ov.index][4] = 0;
          nextLines[ov.index][6] = 0;
        } else if (ov.amount != null) {
          const curQty = Number(nextLines[ov.index][6] || nextLines[ov.index][4] || 1) || 1;
          if (Number(nextLines[ov.index][6] || 0) === 0 && Number(nextLines[ov.index][4] || 0) === 0) {
            nextLines[ov.index][4] = 1;
            nextLines[ov.index][6] = 1;
          }
          const finalQty = Number(nextLines[ov.index][6] || nextLines[ov.index][4] || 1) || 1;
          const newRate = Math.round((Number(ov.amount) / finalQty) * 100) / 100;
          nextLines[ov.index][5] = newRate;
          nextLines[ov.index][7] = newRate;
        } else {
          if (ov.qty != null) {
            nextLines[ov.index][4] = Number(ov.qty);
            nextLines[ov.index][6] = Number(ov.qty);
          }
          if (ov.rate != null) {
            nextLines[ov.index][5] = Number(ov.rate);
            nextLines[ov.index][7] = Number(ov.rate);
          }
        }
      }
    }
  }

  const nextTotal = nextLines.reduce((s, l) => s + Number(l[6] || l[4] || 0) * Number(l[7] || l[5] || 0), 0);
  const reworkHistory = (data.reworkHistory || []).map((r) =>
    (reworkId ? r.id === reworkId : r.status === "pending")
      ? { ...r, status: "resolved", resolvedInRev: nextRev, resolvedAt: new Date().toISOString(), staffNote: body.staffNote || "" }
      : r
  );

  const updatedProposal = {
    ...data,
    rev: nextRev,
    date: new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
    status: mode === "draft" ? "draft" : "published",
    lines: nextLines,
    money: {
      ...data.money,
      contractValue: nextTotal,
    },
    revisionHistory,
    reworkHistory,
    enhancedHash: null,
    lastRevisedBy: session.uniqueId,
    lastRevisedAt: new Date().toISOString(),
  };

  await saveProposalAsync(updatedProposal);

  let mailStatus = "skipped";
  let whatsappStatus = "skipped";
  const origin = req.headers.get("origin") || "";
  const clientUrl = `${origin}/p/${slug}`;

  if (mode === "publish" && body.notifyClient !== false && updatedProposal.client?.email) {
    const proj = updatedProposal.project?.title?.replace(/\.$/, "") || slug;
    const mailRes = await sendMail({
      to: updatedProposal.client.email,
      bcc: process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER,
      subject: `Updated Proposal (Rev ${nextRev}) · ${proj} (${updatedProposal.ref})`,
      text: `Dear ${updatedProposal.client.name},\n\nWe have reworked your proposal as requested (Revision ${nextRev}).\n\nView the updated sheet here: ${clientUrl}\n\n${body.staffNote ? `Note from ISW: ${body.staffNote}\n\n` : ""}Regards,\n${session.name}\nIna SpaceWorks`,
      html: renderInaEmail({
        badge: `UPDATED PROPOSAL · REV ${nextRev}`,
        subtitle: `${updatedProposal.ref} Rev ${nextRev}`,
        title: `Updated prices ready for ${proj}`,
        intro: `Dear ${updatedProposal.client.name}, based on your feedback we have prepared Revision ${nextRev} of your proposal. Open the link below to review the updated prices and accept when ready.`,
        highlight: `Revised Works Total: ₹${Math.round(nextTotal).toLocaleString("en-IN")}`,
        rows: [
          ["Client", updatedProposal.client.name],
          ["Revision", `Rev ${nextRev} (previous: Rev ${oldRev})`],
          body.staffNote ? ["Note from ISW", body.staffNote] : null,
        ],
        ctaLabel: `View Updated Proposal (Rev ${nextRev})`,
        ctaUrl: clientUrl,
      }),
    });
    mailStatus = mailRes.status;
  }

  if (mode === "publish" && body.notifyClient !== false && updatedProposal.client?.mobile) {
    const waRes = await sendWhatsAppDocument({
      to: updatedProposal.client.mobile,
      bodyParams: [updatedProposal.client.name, `${updatedProposal.project?.title?.replace(/\.$/, "")} (Rev ${nextRev})`],
    });
    whatsappStatus = waRes.status;
  }

  await appendProposalAuditEvent({
    slug,
    ref: updatedProposal.ref,
    rev: nextRev,
    action: "PROPOSAL_REWORK_ISSUED",
    actor: session.uniqueId,
    ip: getClientIp(req),
    userAgent: req.headers.get("user-agent") || "unknown",
    detail: `/p/${slug} bumped R${oldRev} → R${nextRev} (total=₹${Math.round(nextTotal)}, mode=${mode}, mail=${mailStatus})`,
    metadata: {
      previousRev: oldRev,
      nextRev,
      contractValue: nextTotal,
      proposalSha256: computeProposalSha256({ proposal: updatedProposal }),
      mailStatus,
    },
  });

  return Response.json({
    ok: true,
    slug,
    rev: nextRev,
    contractValue: nextTotal,
    status: updatedProposal.status,
    mailStatus,
    whatsappStatus,
  });
}
