import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getProposalAsync } from "@/lib/proposals";
import { checkRateLimit } from "@/lib/rateLimit";
import { getClientIp, verifySignedChallenge } from "@/lib/auth";
import { sendMail, sendWhatsAppDocument, renderInaEmail } from "@/lib/mailer";
import { getWritableDataDir } from "@/lib/storage";
import { isSupabaseConfigured, sbUpsert, sbUploadFile } from "@/lib/supabase";
import {
  appendProposalAuditEvent,
  computeProposalSha256,
  saveAcceptanceCertificate,
  sha256Hex,
  verifyProposalAuditChain,
} from "@/lib/evidence";
import { extractNetworkForensics, parseUserAgentSummary, signServerEvidenceSeal } from "@/lib/forensics";

export const runtime = "nodejs";

export async function POST(req) {
  const ip = getClientIp(req);
  const userAgent = req.headers.get("user-agent") || "unknown";
  const rl = checkRateLimit(`accept:${ip}`, { max: 8, windowMs: 60_000 });
  if (!rl.ok) return Response.json({ error: "Too many submissions. Please try again shortly." }, { status: 429 });

  const body = await req.json().catch(() => null);
  if (!body || !body.acceptance || !body.slug) return Response.json({ error: "bad request" }, { status: 400 });
  const data = await getProposalAsync(body.slug);
  if (!data) return Response.json({ error: "unknown proposal" }, { status: 404 });

  const a = body.acceptance;
  if (!a.name?.trim() || !a.company?.trim() || !a.designation?.trim()) {
    return Response.json({ error: "Full name, company, and designation are required." }, { status: 400 });
  }
  if (!/^\+91[6-9]\d{9}$/.test(a.mobile || "") || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email || "")) {
    return Response.json({ error: "Invalid mobile number or email address." }, { status: 400 });
  }

  // Verify Email & Mobile OTP tokens
  const v = body.verification || {};
  const emailProof = verifySignedChallenge(v.emailVerifiedToken);
  const mobileProof = verifySignedChallenge(v.mobileVerifiedToken);

  if (
    !emailProof ||
    emailProof.type !== "otp_verified" ||
    emailProof.slug !== body.slug ||
    emailProof.channel !== "email" ||
    emailProof.target !== String(a.email).trim().toLowerCase() ||
    Date.now() > Number(emailProof.exp || 0)
  ) {
    return Response.json({ error: "Email OTP verification is required and must match the submitted email." }, { status: 400 });
  }

  if (
    !mobileProof ||
    mobileProof.type !== "otp_verified" ||
    mobileProof.slug !== body.slug ||
    mobileProof.channel !== "mobile" ||
    mobileProof.target !== String(a.mobile).trim() ||
    Date.now() > Number(mobileProof.exp || 0)
  ) {
    return Response.json({ error: "Mobile OTP verification is required and must match the submitted mobile number." }, { status: 400 });
  }

  if (!v.consentText || !v.consentCheckedAt) {
    return Response.json({ error: "Explicit consent text and checkbox timestamp are required." }, { status: 400 });
  }

  const pdf = body.pdfBase64 ? Buffer.from(body.pdfBase64, "base64") : null;
  if (pdf && pdf.length > 8 * 1024 * 1024) return Response.json({ error: "pdf too large" }, { status: 413 });

  const serverTimestamp = new Date().toISOString();
  const serverTimestampIst = new Date(serverTimestamp).toLocaleString("en-IN", {
    dateStyle: "long",
    timeStyle: "medium",
    timeZone: "Asia/Kolkata",
  });
  const id = `${body.slug}-${Date.now()}`;
  const transactionId = `TXN-${String(data.ref || body.slug).replace(/[^a-zA-Z0-9-]/g, "")}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const proposalSha256 = computeProposalSha256({ proposal: data, state: body.state, totals: body.totals });
  const acceptedPdfSha256 = pdf ? crypto.createHash("sha256").update(pdf).digest("hex") : null;
  const networkForensics = await extractNetworkForensics(req, ip);
  const deviceSummary = parseUserAgentSummary(userAgent, v.clientDevice || {});
  const deviceFingerprintHash = sha256Hex({
    ua: userAgent,
    model: v.clientDevice?.model || "",
    platform: v.clientDevice?.platform || "",
    screen: v.clientDevice?.screen || "",
    timezone: v.clientDevice?.timezone || "",
    cores: v.clientDevice?.cores || null,
    memoryGb: v.clientDevice?.memoryGb || null,
  });
  const browserDevice = [
    deviceSummary.label,
    v.clientDevice?.screen ? `Screen ${v.clientDevice.screen}` : "",
    v.clientDevice?.timezone ? `TZ ${v.clientDevice.timezone}` : "",
    v.clientDevice?.language ? `Lang ${v.clientDevice.language}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  await appendProposalAuditEvent({
    slug: body.slug,
    ref: data.ref,
    rev: data.rev,
    action: "PROPOSAL_ACCEPTED",
    actor: a.email,
    ip,
    userAgent,
    detail: `Accepted by ${a.name} (${a.designation}, ${a.company}) from ${networkForensics.locationSummary} (${deviceSummary.deviceName}) · Txn ${transactionId}`,
    metadata: {
      transactionId,
      proposalSha256,
      acceptedPdfSha256,
      deviceName: deviceSummary.deviceName,
      deviceFingerprintHash,
      location: networkForensics.locationSummary,
      isp: networkForensics.geo?.isp || "",
      reviewDurationSeconds: v.reviewDurationSeconds ?? null,
      emailOtpRecordId: emailProof.otpRecordId,
      mobileOtpRecordId: mobileProof.otpRecordId,
      consentCheckedAt: v.consentCheckedAt,
    },
  });

  await appendProposalAuditEvent({
    slug: body.slug,
    ref: data.ref,
    rev: data.rev,
    action: "ACCEPTANCE_CERTIFICATE_GENERATED",
    actor: "system",
    ip,
    userAgent,
    detail: `Acceptance Evidence Certificate ${transactionId} sealed`,
    metadata: { transactionId, proposalSha256, acceptedPdfSha256 },
  });

  const chainCheck = await verifyProposalAuditChain(body.slug);
  const serverSeal = signServerEvidenceSeal({
    transactionId,
    proposalSha256,
    acceptedPdfSha256,
    auditHeadHash: chainCheck.headHash,
    serverTimestamp,
    ipAddress: ip,
    verifiedEmail: a.email,
    verifiedMobile: a.mobile,
    deviceFingerprintHash,
  });

  const certificate = {
    transactionId,
    acceptanceId: id,
    clientFullName: a.name,
    verifiedEmail: a.email,
    verifiedMobile: a.mobile,
    company: a.company,
    designation: a.designation,
    proposalSlug: body.slug,
    proposalRef: data.ref,
    proposalVersion: String(data.rev || "1"),
    proposalSha256,
    acceptedPdfSha256,
    serverTimestamp,
    serverTimestampIst,
    ipAddress: ip,
    ipChain: networkForensics.ipChain,
    approxLocation: networkForensics.locationSummary,
    geo: networkForensics.geo,
    deviceName: deviceSummary.deviceName,
    deviceType: deviceSummary.deviceType,
    deviceOs: deviceSummary.os,
    deviceBrowser: deviceSummary.browser,
    browserDevice,
    deviceFingerprintHash,
    rawUserAgent: userAgent,
    pageOpenedAt: v.pageOpenedAt || null,
    reviewDurationSeconds: v.reviewDurationSeconds ?? null,
    acceptedFromUrl: v.acceptedFromUrl || "",
    referrer: v.referrer || "",
    consentText: v.consentText,
    consentCheckedAt: v.consentCheckedAt,
    emailOtpRecord: {
      otpRecordId: emailProof.otpRecordId,
      verifiedAt: emailProof.verifiedAt,
      auditEventHash: emailProof.auditEventHash,
    },
    mobileOtpRecord: {
      otpRecordId: mobileProof.otpRecordId,
      verifiedAt: mobileProof.verifiedAt,
      auditEventHash: mobileProof.auditEventHash,
    },
    totals: body.totals || {},
    auditHeadHash: chainCheck.headHash,
    chainValid: chainCheck.valid,
    serverSeal,
    auditTrail: chainCheck.events,
  };

  await saveAcceptanceCertificate(certificate);

  const filename = `ISW_Proposal_${body.slug}_Accepted.pdf`;
  const certFilename = `ISW_Evidence_Certificate_${transactionId}.json`;
  const result = {
    id,
    transactionId,
    saved: "skipped",
    email: "skipped",
    whatsapp: "skipped",
  };

  try {
    const dir = getWritableDataDir("acceptances");
    await fs.mkdir(dir, { recursive: true });
    const accRecord = {
      id,
      transactionId,
      ref: data.ref,
      rev: data.rev,
      proposalSha256,
      auditHeadHash: chainCheck.headHash,
      receivedAt: serverTimestamp,
      ...body,
      pdfBase64: undefined,
    };
    await fs.writeFile(path.join(dir, id + ".json"), JSON.stringify(accRecord, null, 1), { flag: "wx" });
    if (pdf) await fs.writeFile(path.join(dir, id + ".pdf"), pdf, { flag: "wx" });

    if (isSupabaseConfigured()) {
      const pdfPath = pdf ? `acceptances/${id}.pdf` : null;
      if (pdf) await sbUploadFile(pdfPath, pdf, "application/pdf");
      await sbUpsert(
        "isw_acceptances",
        {
          id,
          slug: body.slug,
          ref: data.ref,
          rev: data.rev,
          client_name: a.name,
          client_email: a.email,
          client_mobile: a.mobile,
          works_total: body.totals?.works ?? null,
          summary: body.summary || "",
          pdf_path: pdfPath,
          data: accRecord,
          received_at: accRecord.receivedAt,
        },
        "id"
      );
    }
    result.saved = "ok";
  } catch (e) {
    result.saved = "failed: " + e.message;
  }

  const notifyTo = process.env.ISW_NOTIFY_EMAIL || process.env.SMTP_USER;
  const projectTitle = data.project.title.replace(/\.$/, "");
  const subject = `Your accepted proposal · ${projectTitle} · ${data.ref} R${data.rev} · ${transactionId}`;
  const text = `Dear ${a.name},\n\nThank you for accepting our proposal for ${a.address}.\nTransaction ID: ${transactionId}\nProposal SHA-256: ${proposalSha256}\n\nYour accepted copy and tamper-evident acceptance evidence record are attached.\n\nIna SpaceWorks\n${data.company.phone} · ${data.company.email}`;
  const worksStr = body.totals?.works != null ? `₹${Math.round(body.totals.works).toLocaleString("en-IN")}` : "";

  const clientHtml = renderInaEmail({
    badge: "PROPOSAL ACCEPTED · VERIFIED",
    subtitle: `${data.ref} Rev ${data.rev} · ${transactionId}`,
    title: `Thank you, ${a.name}`,
    intro: `We have recorded your tamper-evident acceptance for ${projectTitle}. Your signed copy on Ina SpaceWorks letterhead and acceptance evidence record are attached.`,
    highlight: worksStr ? `Accepted Works: ${worksStr}` : "",
    rows: [
      ["Transaction ID", transactionId],
      ["Signatory", `${a.name} (${a.designation}, ${a.company})`],
      ["Verified Email", `${a.email} (${emailProof.otpRecordId})`],
      ["Verified Mobile", `${a.mobile} (${mobileProof.otpRecordId})`],
      ["Proposal SHA-256", proposalSha256],
      ["Audit Head Hash", chainCheck.headHash],
      ["Server Timestamp", serverTimestampIst],
    ],
    summaryBlock: body.summary || "",
  });

  const certJsonBuf = Buffer.from(JSON.stringify(certificate, null, 2), "utf8");
  const clientAttachments = pdf ? [{ filename, content: pdf }] : [];
  const adminAttachments = [
    ...(pdf ? [{ filename, content: pdf }] : []),
    { filename: certFilename, content: certJsonBuf },
  ];

  const m1 = await sendMail({
    to: a.email,
    bcc: notifyTo,
    subject,
    text,
    html: clientHtml,
    attachments: clientAttachments,
  });

  if (notifyTo) {
    const adminHtml = renderInaEmail({
      badge: "NEW ACCEPTANCE · TAMPER-EVIDENT RECORD",
      subtitle: `${data.ref} Rev ${data.rev} · ${transactionId}`,
      title: `${a.name} (${a.company}) accepted ${projectTitle}`,
      intro: "A client completed OTP-verified acceptance. The accepted PDF and tamper-evident Acceptance Evidence Certificate are attached.",
      highlight: worksStr ? `Accepted Works: ${worksStr}` : "",
      rows: [
        ["Transaction ID", transactionId],
        ["Client & Role", `${a.name} · ${a.designation}, ${a.company}`],
        ["Verified Mobile", `${a.mobile} (${mobileProof.otpRecordId})`],
        ["Verified Email", `${a.email} (${emailProof.otpRecordId})`],
        ["Site Address", a.address],
        ["IP & Location", `${ip} (${networkForensics.locationSummary}${networkForensics.geo?.isp ? " · " + networkForensics.geo.isp : ""})`],
        ["Device & OS", `${deviceSummary.label} (FP ${deviceFingerprintHash.slice(0, 12)})`],
        ["Server Timestamp", `${serverTimestampIst}${v.reviewDurationSeconds != null ? ` · Reviewed ${v.reviewDurationSeconds}s` : ""}`],
        ["Proposal SHA-256", proposalSha256],
        ["Accepted PDF SHA-256", acceptedPdfSha256 || "—"],
        ["Server HMAC Seal", serverSeal],
        ["Audit Chain", `${chainCheck.totalEvents} events · Head ${chainCheck.headHash.slice(0, 20)}…`],
      ],
      summaryBlock: body.summary || "",
    });
    await sendMail({
      to: notifyTo,
      subject: `Accepted: ${data.ref} R${data.rev} by ${a.name} (${a.company}) · ${transactionId}`,
      text: `${a.name} (${a.designation}, ${a.company})\n${a.mobile} · ${a.email}\nTxn: ${transactionId}\nSHA-256: ${proposalSha256}\nAudit Head: ${chainCheck.headHash}\nAccepted ${serverTimestampIst}\n\n${body.summary}`,
      html: adminHtml,
      attachments: adminAttachments,
    });
  }
  result.email = m1.status;

  if (pdf) {
    const w1 = await sendWhatsAppDocument({
      to: a.mobile,
      filename,
      pdfBuffer: pdf,
      bodyParams: [a.name, data.project.title.replace(/\.$/, "")],
    });
    if (w1.status === "sent" && process.env.ISW_WHATSAPP) {
      await sendWhatsAppDocument({
        to: process.env.ISW_WHATSAPP,
        filename,
        pdfBuffer: pdf,
        bodyParams: [a.name, data.project.title.replace(/\.$/, "")],
      });
    }
    result.whatsapp = w1.status;
  }

  return Response.json(result);
}
