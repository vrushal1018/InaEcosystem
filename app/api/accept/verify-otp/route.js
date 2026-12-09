import { getClientIp, hashValue, signChallenge, verifySignedChallenge } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { getProposalAsync } from "@/lib/proposals";
import { appendProposalAuditEvent } from "@/lib/evidence";

export const runtime = "nodejs";

export async function POST(req) {
  const ip = getClientIp(req);
  const userAgent = req.headers.get("user-agent") || "unknown";
  const rl = checkRateLimit(`accept-verify-otp:${ip}`, { max: 20, windowMs: 60_000 });
  if (!rl.ok) {
    return Response.json({ error: "Too many verification attempts. Please try again shortly." }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const challengeToken = String(body?.challengeToken || "").trim();
  const otp = String(body?.otp || "").trim();

  if (!challengeToken || !/^\d{6}$/.test(otp)) {
    return Response.json({ error: "Please enter the 6-digit OTP code." }, { status: 400 });
  }

  const challenge = verifySignedChallenge(challengeToken);
  if (!challenge || !challenge.otpRecordId || !challenge.slug || !challenge.channel || !challenge.target) {
    return Response.json({ error: "Invalid or tampered OTP session. Please request a new code." }, { status: 400 });
  }
  if (Date.now() > Number(challenge.exp || 0)) {
    return Response.json({ error: "OTP has expired. Please request a new code." }, { status: 400 });
  }

  const expectedHash = hashValue(`${challenge.slug}:${challenge.channel}:${challenge.target}:${otp}`);
  if (expectedHash !== challenge.codeHash) {
    return Response.json({ error: "Incorrect OTP code. Please check and try again." }, { status: 401 });
  }

  const proposal = await getProposalAsync(challenge.slug);
  const verifiedAt = new Date().toISOString();

  const auditEvent = await appendProposalAuditEvent({
    slug: challenge.slug,
    ref: proposal?.ref || "",
    rev: proposal?.rev || "1",
    action: challenge.channel === "email" ? "EMAIL_OTP_VERIFIED" : "MOBILE_OTP_VERIFIED",
    actor: challenge.target,
    ip,
    userAgent,
    detail: `${challenge.channel.toUpperCase()} OTP verified (${challenge.otpRecordId})`,
    metadata: {
      otpRecordId: challenge.otpRecordId,
      channel: challenge.channel,
      target: challenge.target,
      verifiedAt,
    },
  });

  const verifiedToken = signChallenge({
    type: "otp_verified",
    otpRecordId: challenge.otpRecordId,
    slug: challenge.slug,
    channel: challenge.channel,
    target: challenge.target,
    issuedAt: challenge.issuedAt,
    verifiedAt,
    auditEventId: auditEvent.eventId,
    auditEventHash: auditEvent.eventHash,
    exp: Date.now() + 24 * 60 * 60 * 1000, // valid 24h for completing acceptance
  });

  return Response.json({
    ok: true,
    otpRecordId: challenge.otpRecordId,
    channel: challenge.channel,
    target: challenge.target,
    verifiedAt,
    auditEventHash: auditEvent.eventHash,
    verifiedToken,
  });
}
