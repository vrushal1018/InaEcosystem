import crypto from "crypto";
import { cookies } from "next/headers";
import { findSession, getSecretKey, saveSession } from "./db";

export const SESSION_COOKIE = "isw_id_token";
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

function signHmac(data) {
  return crypto.createHmac("sha256", getSecretKey()).update(data).digest("base64url");
}

export function hashValue(val) {
  return crypto.createHmac("sha256", getSecretKey()).update(String(val)).digest("hex");
}

export function signChallenge(challengeObj) {
  const payload = b64url(JSON.stringify(challengeObj));
  return `${payload}.${signHmac(payload)}`;
}

export function verifySignedChallenge(signedToken) {
  if (!signedToken || typeof signedToken !== "string" || !signedToken.includes(".")) return null;
  const [payload, sig] = signedToken.split(".");
  if (!payload || !sig) return null;
  const expected = signHmac(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function createIdTokenSession(emp, meta = {}) {
  const tokenId = crypto.randomUUID();
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const payload = b64url(
    JSON.stringify({
      jti: tokenId,
      uid: emp.uniqueId,
      name: emp.name,
      email: emp.email,
      mobile: emp.mobile,
      role: emp.role,
      exp: expiresAt,
    })
  );
  const sig = signHmac(payload);
  const token = `${payload}.${sig}`;

  saveSession({
    tokenId,
    tokenHash: hashValue(token),
    uniqueId: emp.uniqueId,
    name: emp.name,
    email: emp.email,
    mobile: emp.mobile,
    role: emp.role,
    ip: meta.ip || "unknown",
    userAgent: meta.userAgent || "unknown",
    createdAt: new Date(now).toISOString(),
    expiresAt,
    revoked: false,
  });

  return { token, tokenId, expiresAt };
}

export function verifyIdToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = signHmac(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed.jti || !parsed.exp || Date.now() > parsed.exp) return null;

    const dbSession = findSession(parsed.jti);
    if (dbSession) {
      if (dbSession.revoked || Date.now() > dbSession.expiresAt) return null;
      if (dbSession.tokenHash !== hashValue(token)) return null;
      return dbSession;
    }

    // Stateless fallback for serverless containers where /tmp/sessions.json is per-instance
    return {
      tokenId: parsed.jti,
      uniqueId: parsed.uid,
      name: parsed.name || parsed.uid,
      email: parsed.email || "",
      mobile: parsed.mobile || "",
      role: parsed.role || "staff",
      expiresAt: parsed.exp,
      revoked: false,
    };
  } catch {
    return null;
  }
}

export function getCurrentSession() {
  const jar = cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  return verifyIdToken(token);
}

export function getClientIp(req) {
  const fwd = req?.headers?.get?.("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req?.headers?.get?.("x-real-ip") || "127.0.0.1";
}
