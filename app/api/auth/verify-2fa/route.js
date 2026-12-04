import { NextResponse } from "next/server";
import { appendAuditLog, findEmployee, getOtpChallenge, updateOtpChallenge } from "@/lib/db";
import { createIdTokenSession, getClientIp, hashValue, SESSION_COOKIE } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

export async function POST(req) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`2fa:${ip}`, { max: 15, windowMs: 60_000 });
  if (!rl.ok) {
    return NextResponse.json({ error: "Too many 2FA attempts. Please wait a minute." }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const challengeId = String(body?.challengeId || "").trim();
  const code = String(body?.code || "").trim();

  if (!challengeId || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "Enter a valid 6-digit verification code." }, { status: 400 });
  }

  const challenge = getOtpChallenge(challengeId);
  if (!challenge || challenge.verified) {
    return NextResponse.json({ error: "Invalid or already used 2FA challenge." }, { status: 401 });
  }
  if (Date.now() > challenge.expiresAt) {
    return NextResponse.json({ error: "2FA code expired. Please sign in again." }, { status: 401 });
  }
  if (challenge.attempts >= 5) {
    return NextResponse.json({ error: "Too many incorrect attempts. Please sign in again." }, { status: 403 });
  }

  if (challenge.codeHash !== hashValue(code)) {
    updateOtpChallenge(challengeId, { attempts: challenge.attempts + 1 });
    appendAuditLog({ actor: challenge.uniqueId, action: "2FA_FAILED", detail: "Wrong OTP entered", ip });
    return NextResponse.json({ error: "Incorrect 2FA code." }, { status: 401 });
  }

  updateOtpChallenge(challengeId, { verified: true, verifiedAt: new Date().toISOString() });

  const emp = findEmployee({
    email: challenge.email,
    mobile: challenge.mobile,
    uniqueId: challenge.uniqueId,
  });
  if (!emp) {
    return NextResponse.json({ error: "Employee account is no longer active." }, { status: 403 });
  }

  const { token, tokenId, expiresAt } = createIdTokenSession(emp, {
    ip,
    userAgent: req.headers.get("user-agent") || "unknown",
  });

  appendAuditLog({
    actor: emp.uniqueId,
    action: "LOGIN_SUCCESS",
    detail: `ID token ${tokenId} generated & saved in DB (${emp.role})`,
    ip,
  });

  const res = NextResponse.json({
    ok: true,
    tokenId,
    expiresAt,
    user: { uniqueId: emp.uniqueId, name: emp.name, email: emp.email, role: emp.role },
    redirectTo: emp.role === "admin" ? "/panel" : "/panel",
  });

  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 12 * 60 * 60,
  });

  return res;
}
