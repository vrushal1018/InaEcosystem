import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { appendProposalAuditEvent, computeProposalSha256 } from "@/lib/evidence";
import { getProposalAsync, saveProposalAsync } from "@/lib/proposals";
import { sendMail, sendWhatsAppDocument, renderInaEmail } from "@/lib/mailer";
import { getWritableDataDir, getWritablePublicUploadDir } from "@/lib/storage";
import { sbDownloadFile, sbUploadFile } from "@/lib/supabase";

export const runtime = "nodejs";

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const mode = body?.mode === "draft" ? "draft" : "publish";

  // Publishing an existing draft from the Preview Bar
  if (mode === "publish" && body?.slug && !body?.projectTitle) {
    const existing = await getProposalAsync(String(body.slug).trim());
    if (!existing) return Response.json({ error: "Draft proposal not found" }, { status: 404 });

    const updated = { ...existing, status: "published", publishedAt: new Date().toISOString() };
    await saveProposalAsync(updated);

    const origin = req.headers.get("origin") || "";
    const clientUrl = `${origin}/p/${existing.slug}`;
    let mailStatus = "skipped";
    let whatsappStatus = "skipped";
    const shouldNotify = body.notifyClient !== false;

    if (shouldNotify && existing.client?.email) {
      const proj = existing.project?.title?.replace(/\.$/, "") || existing.slug;
      const mailRes = await sendMail({
        to: existing.client.email,
        bcc: process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER,
        subject: `Ina SpaceWorks Proposal · ${proj} (${existing.ref})`,
        text: `Dear ${existing.client.name},\n\nYour interactive proposal is ready.\n\nView, compare, and accept your proposal here: ${clientUrl}\n\nRegards,\n${session.name}\nIna SpaceWorks`,
        html: renderInaEmail({
          badge: "ONLINE PROPOSAL",
          subtitle: `${existing.ref} Rev ${existing.rev}`,
          title: `Your proposal for ${proj} is ready`,
          intro: `Dear ${existing.client.name}, your interactive design & execution proposal from Ina SpaceWorks is ready to review. You can explore 2D/3D designs, compare estimates, choose your preferred pricing, and accept online.`,
          rows: [
            ["Client", existing.client.name],
            ["Project", proj],
            ["Site", existing.project?.site || "—"],
            ["Contract Value", existing.money?.contractValue ? `₹${Math.round(existing.money.contractValue).toLocaleString("en-IN")}` : "—"],
            ["Valid For", `${existing.validDays || 30} days from ${existing.date}`],
          ],
          ctaLabel: "Open Interactive Proposal",
          ctaUrl: clientUrl,
        }),
      });
      mailStatus = mailRes.status;
    }

    if (shouldNotify && existing.client?.mobile) {
      const waRes = await sendWhatsAppDocument({
        to: existing.client.mobile,
        bodyParams: [existing.client.name, existing.project?.title?.replace(/\.$/, "") || "Proposal"],
      });
      whatsappStatus = waRes.status;
    }

    await appendProposalAuditEvent({
      slug: existing.slug,
      ref: existing.ref,
      rev: existing.rev,
      action: mailStatus === "sent" || whatsappStatus === "sent" ? "PROPOSAL_LINK_SENT" : "PROPOSAL_PUBLISHED",
      actor: session.uniqueId,
      ip: getClientIp(req),
      userAgent: req.headers.get("user-agent") || "unknown",
      detail: `Published draft /p/${existing.slug} for ${existing.client?.name} (mail=${mailStatus}, wa=${whatsappStatus})`,
      metadata: { mailStatus, whatsappStatus, proposalSha256: computeProposalSha256({ proposal: updated }) },
    });

    return Response.json({
      ok: true,
      slug: existing.slug,
      status: "published",
      clientUrl: `/p/${existing.slug}`,
      mailStatus,
      whatsappStatus,
    });
  }

  if (!body?.projectTitle || !body?.clientName) {
    return Response.json({ error: "projectTitle and clientName are required" }, { status: 400 });
  }

  const baseSlug = String(body.projectTitle)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28) || "proposal";
  const tokenSuffix = crypto.randomBytes(3).toString("hex");
  const slug = `${baseSlug}-${tokenSuffix}`;

  const { dir: publicDir, urlPrefix } = getWritablePublicUploadDir(slug);
  await fs.mkdir(publicDir, { recursive: true });
  const batchId = String(body.batchId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const uploadDir = getWritableDataDir("uploads", batchId);

  const views = [];
  const drawings = [];

  for (const f of body.files || []) {
    if (!batchId || !f.name) continue;
    const baseName = path.basename(f.name);
    const src = path.join(uploadDir, baseName);
    const dest = path.join(publicDir, baseName);
    try {
      let buf = null;
      try {
        buf = await fs.readFile(src);
      } catch {
        buf = await sbDownloadFile(`uploads/${batchId}/${baseName}`);
      }
      if (!buf) continue;
      await fs.writeFile(dest, buf);
      await sbUploadFile(`public/${slug}/${baseName}`, buf, f.mime || "application/octet-stream");
      const url = `${urlPrefix}/${baseName}`;
      if (f.docType === "image") {
        if (f.category === "2d-drawing") {
          drawings.push([url, url, f.room || f.description || f.originalName || "2D Plan", f.description || "Detail from the final plan"]);
        } else {
          const caption = f.angle && f.angle !== "Overview" && !String(f.description || "").toLowerCase().includes(f.angle.toLowerCase())
            ? `${f.angle} · ${f.description || "View"}`
            : (f.description || f.angle || "View");
          views.push([f.room || f.description || f.originalName || "3D View", caption, url]);
        }
      } else if (f.docType === "pdf") {
        drawings.push([url, url, f.description || f.originalName || "2D Drawing", "Uploaded PDF"]);
      }
    } catch {
      // skip missing
    }
  }

  // Use sunrays-1306 as structural template for company terms/team defaults if omitted
  const template = await getProposalAsync("sunrays-1306");
  const totalRec = (body.lines || []).reduce((s, l) => s + Number(l[6] || l[4] || 0) * Number(l[7] || l[5] || 0), 0);
  const contractValue = Number(body.contractValue || totalRec || 1500000);
  const fee = body.fee !== undefined && body.fee !== "" ? Number(body.fee) : 100000;

  const proposalJson = {
    slug,
    status: mode === "draft" ? "draft" : "published",
    publishedAt: mode === "draft" ? null : new Date().toISOString(),
    ref: body.ref || `ISW/PR/26-27/${Math.floor(100 + Math.random() * 899)}`,
    rev: String(body.rev || "1"),
    date: new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
    validDays: 30,
    pageSizePreference: body.pageSizePreference === "A3" ? "A3" : "A4",
    primaryLabel: body.primaryLabel || "ISW estimate",
    vendors: Array.isArray(body.vendors) ? body.vendors : [],
    client: {
      name: body.clientName,
      email: body.clientEmail || "",
      mobile: body.clientMobile || "",
      defaultAddress: {
        flat: "",
        floor: "",
        building: body.projectTitle,
        location: body.site || "",
        landmark: "",
        details: "",
        city: body.city || "Thane",
        state: body.state || "Maharashtra",
        pin: "",
      },
      mapCenter: template?.client?.mapCenter || { lat: 19.2605, lng: 72.9705 },
    },
    project: {
      title: body.projectTitle.endsWith(".") ? body.projectTitle : `${body.projectTitle}.`,
      site: body.site || "Mumbai / Thane",
      role: "Design and Project Management Consultancy",
      carpetArea: body.carpetArea || "As per site plan",
      timeOnSite: body.timeOnSite || "About 3 months",
      finalPlanRef: body.finalPlanRef || "ISW/SDS/26-27/NEW",
      finalPlanDate: new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
    },
    money: {
      contractValue,
      fee,
      feeSchedule: [
        [50, Math.round(fee * 0.5), "Advance, on acceptance"],
        [25, Math.round(fee * 0.25), "At the end of the second month"],
        [25, Math.round(fee * 0.25), "At the end of the third month"],
      ],
    },
    sections: body.sections && Object.keys(body.sections).length ? body.sections : { A: "General Works" },
    lineColumns: template?.lineColumns || [
      "section", "item", "location", "unit", "recQty", "recRate", "iswQty", "iswRate", "tanishkaQty", "tanishkaRate",
    ],
    lines: body.lines || [],
    suggestions: body.suggestions || [],
    lineNotes: body.lineNotes || {},
    brief: template?.brief || [
      ["Scope Overview", body.briefNote || "Customized interior design & execution proposal."],
    ],
    drawings: drawings.length ? drawings : template?.drawings || [],
    views: views.length ? views : template?.views || [],
    terms: template?.terms || [],
    warranty: template?.warranty || { items: [], text: "" },
    contractorTerms: template?.contractorTerms || [],
    included: template?.included || [],
    excluded: template?.excluded || [],
    journey: template?.journey || [],
    journeyNow: template?.journeyNow ?? 0,
    team: template?.team || [],
    company: template?.company || { phone: "+91 9156 802 555", email: "evolve@inaspaceworks.com" },
    lead: template?.lead || { name: session.name, title: "Design & Project Lead", photo: "jai.jpg" },
    createdBy: { uniqueId: session.uniqueId, name: session.name, createdAt: new Date().toISOString() },
    sourceFiles: {
      batchId,
      primaryExcel: (body.files || []).find((f) => f.docType === "excel" && f.excelRole !== "vendor")?.name || null,
      vendorExcels: (body.files || [])
        .filter((f) => f.docType === "excel" && f.excelRole === "vendor")
        .map((f) => ({ filename: f.name, name: f.vendorName || f.originalName })),
    },
  };

  await saveProposalAsync(proposalJson);

  const origin = req.headers.get("origin") || "";
  const clientUrl = `${origin}/p/${slug}`;

  // Only send client email & WhatsApp when actually published (not in draft preview)
  let mailStatus = "skipped";
  let whatsappStatus = "skipped";

  if (mode === "publish" && body.notifyClient && body.clientEmail) {
    const mailRes = await sendMail({
      to: body.clientEmail,
      bcc: process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER,
      subject: `Ina SpaceWorks Proposal · ${body.projectTitle} (${proposalJson.ref})`,
      text: `Dear ${body.clientName},\n\nYour interactive proposal is ready.\n\nView & customize your proposal here: ${clientUrl}\n\nRegards,\n${session.name}\nIna SpaceWorks`,
      html: renderInaEmail({
        badge: "ONLINE PROPOSAL",
        subtitle: `${proposalJson.ref} Rev ${proposalJson.rev}`,
        title: `Your proposal for ${body.projectTitle} is ready`,
        intro: `Dear ${body.clientName}, your interactive design & execution proposal from Ina SpaceWorks is ready to review. You can explore 2D/3D designs, compare estimates, choose your preferred pricing, and accept online.`,
        rows: [
          ["Client", body.clientName],
          ["Project", body.projectTitle],
          ["Site", body.site || "—"],
          ["Contract Value", `₹${Math.round(contractValue).toLocaleString("en-IN")}`],
          ["Valid For", `${proposalJson.validDays} days from ${proposalJson.date}`],
        ],
        ctaLabel: "Open Interactive Proposal",
        ctaUrl: clientUrl,
      }),
    });
    mailStatus = mailRes.status;
  }

  if (mode === "publish" && body.notifyClient && body.clientMobile) {
    const waRes = await sendWhatsAppDocument({
      to: body.clientMobile,
      bodyParams: [body.clientName, body.projectTitle],
    });
    whatsappStatus = waRes.status;
  }

  const proposalSha256 = computeProposalSha256({ proposal: proposalJson });
  await appendProposalAuditEvent({
    slug,
    ref: proposalJson.ref,
    rev: proposalJson.rev,
    action: "PROPOSAL_GENERATED",
    actor: session.uniqueId,
    ip: getClientIp(req),
    userAgent: req.headers.get("user-agent") || "unknown",
    detail: `Generated /p/${slug} (${proposalJson.ref} Rev ${proposalJson.rev})`,
    metadata: { proposalSha256, mode },
  });

  if (mode === "publish" && (mailStatus === "sent" || whatsappStatus === "sent")) {
    await appendProposalAuditEvent({
      slug,
      ref: proposalJson.ref,
      rev: proposalJson.rev,
      action: "PROPOSAL_LINK_SENT",
      actor: session.uniqueId,
      ip: getClientIp(req),
      userAgent: req.headers.get("user-agent") || "unknown",
      detail: `Proposal link sent to ${body.clientEmail || body.clientMobile} (mail=${mailStatus}, wa=${whatsappStatus})`,
      metadata: { mailStatus, whatsappStatus },
    });
  }

  return Response.json({
    ok: true,
    slug,
    status: proposalJson.status,
    clientUrl: `/p/${slug}`,
    previewUrl: `/p/${slug}?preview=1`,
    mailStatus,
    whatsappStatus,
  });
}
