import crypto from "crypto";
import { getClientIp, hashValue, signChallenge } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { getProposalAsync } from "@/lib/proposals";
import { sendMail, renderInaEmail } from "@/lib/mailer";
import { appendProposalAuditEvent } from "@/lib/evidence";

export const runtime = "nodejs";

async function dispatchMobileOtp({ mobile, otp, clientName, projectTitle }) {
  // 1. Optional Twilio SMS if configured
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM) {
    try {
      const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
      const form = new URLSearchParams({
        To: mobile,
        From: process.env.TWILIO_FROM,
        Body: `Ina SpaceWorks: Your verification OTP for ${projectTitle} is ${otp}. Valid for 10 minutes.`,
      });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
        {
          method: "POST",
          headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        }
      );
      if (res.ok) return { status: "sent", provider: "twilio-sms" };
    } catch {
      // fall through
    }
  }

  // 2. Optional WhatsApp Cloud API text message if configured
  if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
    try {
      const G = `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}`;
      const res = await fetch(G + "/messages", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env.WHATSAPP_TOKEN,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: mobile.replace("+", ""),
          type: "text",
          text: {
            body: `Hello ${clientName || "Client"}, your Ina SpaceWorks proposal verification OTP is ${otp}. Valid for 10 minutes.`,
          },
        }),
      });
      if (res.ok) return { status: "sent", provider: "whatsapp" };
    } catch {
      // fall through
    }
  }

  return { status: "preview", provider: "on-screen-sandbox" };
}

export async function POST(req) {
  const ip = getClientIp(req);
  const userAgent = req.headers.get("user-agent") || "unknown";
  const rl = checkRateLimit(`accept-otp:${ip}`, { max: 15, windowMs: 60_000 });
  if (!rl.ok) {
    return Response.json({ error: "Too many OTP requests. Please wait a minute and try again." }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const slug = String(body?.slug || "").trim();
  const channel = body?.channel === "email" ? "email" : body?.channel === "mobile" ? "mobile" : "";
  const clientName = String(body?.name || "").trim();
  const rawTarget = String(body?.target || "").trim();

  if (!slug || !channel || !rawTarget) {
    return Response.json({ error: "Proposal slug, channel, and target contact are required." }, { status: 400 });
  }

  const proposal = await getProposalAsync(slug);
  if (!proposal) return Response.json({ error: "Unknown proposal" }, { status: 404 });

  let target = rawTarget;
  if (channel === "email") {
    target = rawTarget.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      return Response.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
  } else {
    const digits = rawTarget.replace(/[^0-9]/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return Response.json({ error: "Please enter a valid 10-digit Indian mobile number." }, { status: 400 });
    }
    target = `+91${digits}`;
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const otpRecordId = `OTP-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes
  const codeHash = hashValue(`${slug}:${channel}:${target}:${otp}`);
  const projectTitle = (proposal.project?.title || slug).replace(/\.$/, "");

  let delivery = { status: "skipped", provider: "none" };
  if (channel === "email") {
    const mailRes = await sendMail({
      to: target,
      subject: `Verification Code ${otp} · Ina SpaceWorks Proposal (${proposal.ref})`,
      text: `Hello ${clientName || "Client"},\n\nYour email verification OTP for accepting proposal ${proposal.ref} Rev ${proposal.rev} (${projectTitle}) is: ${otp}\n\nThis code expires in 10 minutes.\n\nIna SpaceWorks`,
      html: renderInaEmail({
        badge: "CLIENT VERIFICATION · OTP",
        subtitle: `${proposal.ref} Rev ${proposal.rev}`,
        title: `Verify your email address`,
        intro: `Hello ${clientName || "Client"}, enter the 6-digit verification code below to confirm control of your email address for ${projectTitle}. This code expires in 10 minutes.`,
        highlight: otp,
        rows: [
          ["Proposal", `${proposal.ref} Rev ${proposal.rev}`],
          ["Email", target],
          ["Verification Ref", otpRecordId],
        ],
      }),
    });
    delivery = { status: mailRes.status, provider: "email" };
  } else {
    delivery = await dispatchMobileOtp({ mobile: target, otp, clientName, projectTitle });
  }

  const challengeToken = signChallenge({
    otpRecordId,
    slug,
    channel,
    target,
    codeHash,
    exp: expiresAt,
    issuedAt: new Date().toISOString(),
  });

  await appendProposalAuditEvent({
    slug,
    ref: proposal.ref,
    rev: proposal.rev,
    action: channel === "email" ? "EMAIL_OTP_SENT" : "MOBILE_OTP_SENT",
    actor: target,
    ip,
    userAgent,
    detail: `${channel.toUpperCase()} OTP issued (${otpRecordId}, delivery=${delivery.status}/${delivery.provider})`,
    metadata: { otpRecordId, channel, target, provider: delivery.provider },
  });

  const showPreviewOtp = delivery.status !== "sent";

  return Response.json({
    ok: true,
    otpRecordId,
    channel,
    target,
    challengeToken,
    delivery: delivery.status,
    provider: delivery.provider,
    expiresInSeconds: 600,
    previewOtp: showPreviewOtp ? otp : undefined,
  });
}
