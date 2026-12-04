import crypto from "crypto";
import { appendAuditLog, findEmployee, saveOtpChallenge } from "@/lib/db";
import { getClientIp, hashValue, signChallenge } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { sendMail, renderInaEmail } from "@/lib/mailer";

export const runtime = "nodejs";

export async function POST(req) {
  try {
    const ip = getClientIp(req);
  const rl = checkRateLimit(`login:${ip}`, { max: 12, windowMs: 60_000 });
  if (!rl.ok) {
    return Response.json({ error: "Too many login attempts. Try again shortly." }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const email = String(body?.email || "").trim();
  const mobile = String(body?.mobile || "").trim();
  const uniqueId = String(body?.uniqueId || "").trim();

  if (!email || !mobile || !uniqueId) {
    return Response.json({ error: "Email address, mobile number, and unique ID are all required." }, { status: 400 });
  }

  const emp = findEmployee({ email, mobile, uniqueId });
  if (!emp) {
    appendAuditLog({ actor: uniqueId || email, action: "LOGIN_FAILED", detail: `Invalid credentials for ${email}`, ip });
    return Response.json({ error: "Verification failed: employee email, mobile number, or unique ID did not match." }, { status: 401 });
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const cid = crypto.randomUUID();
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const codeHash = hashValue(otp);

  saveOtpChallenge({
    challengeId: cid,
    uniqueId: emp.uniqueId,
    email: emp.email,
    mobile: emp.mobile,
    codeHash,
    expiresAt,
    attempts: 0,
    verified: false,
    createdAt: new Date().toISOString(),
  });

  const challengeId = signChallenge({
    cid,
    uid: emp.uniqueId,
    email: emp.email,
    mobile: emp.mobile,
    codeHash,
    exp: expiresAt,
  });

  const mailRes = await sendMail({
    to: emp.email,
    bcc: process.env.ISW_NOTIFY_EMAIL || undefined,
    subject: `ISW Panel 2FA Code: ${otp}`,
    text: `Hello ${emp.name},\n\nYour 2FA verification code for ISW Panel (${emp.uniqueId}) is: ${otp}\n\nThis code expires in 5 minutes.`,
    html: renderInaEmail({
      badge: "INTERNAL PORTAL · 2FA",
      subtitle: "Security Verification",
      title: `Hello ${emp.name}`,
      intro: `Use the 6-digit verification code below to complete your sign-in to ISW Panel (${emp.uniqueId}). This code expires in 5 minutes.`,
      highlight: otp,
      rows: [["Employee ID", emp.uniqueId], ["Email", emp.email], ["Role", emp.role.toUpperCase()]],
    }),
  });

  appendAuditLog({
    actor: emp.uniqueId,
    action: "OTP_ISSUED",
    detail: `2FA challenge created (${mailRes.status})`,
    ip,
  });

  // In local/dev mode when SMTP is not configured, return devOtp so the flow can be tested end-to-end.
  const isDevFallback = mailRes.status !== "sent" && process.env.NODE_ENV !== "production";

  return Response.json({
    ok: true,
    challengeId,
    employee: { name: emp.name, role: emp.role, uniqueId: emp.uniqueId },
    delivery: mailRes.status,
    devOtp: isDevFallback ? otp : undefined,
    expiresInSeconds: 300,
  });
  } catch (e) {
    console.error("login error:", e);
    return Response.json({ error: e.message || "Internal login error" }, { status: 500 });
  }
}
