import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";

function resolveDbDir() {
  const localDir = path.join(process.cwd(), "data", "db");
  if (!process.env.VERCEL) {
    try {
      fs.mkdirSync(localDir, { recursive: true });
      fs.accessSync(localDir, fs.constants.W_OK);
      return localDir;
    } catch {
      // fall through to tmpdir on read-only hosts
    }
  }
  const tmpDir = path.join(os.tmpdir(), "isw-data", "db");
  fs.mkdirSync(tmpDir, { recursive: true });
  return tmpDir;
}

const DB_DIR = resolveDbDir();

function ensureDir() {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
}

function readJson(file, fallback) {
  ensureDir();
  const p = path.join(DB_DIR, file);
  if (!fs.existsSync(p)) {
    fs.writeFileSync(p, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  ensureDir();
  const p = path.join(DB_DIR, file);
  const tmp = p + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, p);
}

const DEFAULT_EMPLOYEES = [
  {
    uniqueId: "ISW-ADM-001",
    name: "Jai Salil",
    email: "jaisalil.s@inaspaceworks.com",
    mobile: "+919156802555",
    role: "admin",
    active: true,
    createdAt: "2026-11-01T00:00:00.000Z",
  },
  {
    uniqueId: "ISW-EMP-001",
    name: "ISW Studio Staff",
    email: "evolve@inaspaceworks.com",
    mobile: "+919820000001",
    role: "staff",
    active: true,
    createdAt: "2026-11-01T00:00:00.000Z",
  },
];

export function getSecretKey() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (process.env.VERCEL) {
    // Deterministic fallback across serverless containers when AUTH_SECRET is not explicitly set
    const seed = process.env.SMTP_PASS || process.env.GEMINI_API_KEY || process.env.VERCEL_URL || "isw-vercel-fallback-key";
    return crypto.createHash("sha256").update(seed).digest("hex");
  }
  ensureDir();
  const secretFile = path.join(DB_DIR, ".secret");
  if (fs.existsSync(secretFile)) return fs.readFileSync(secretFile, "utf8").trim();
  const key = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(secretFile, key, "utf8");
  return key;
}

export function normalizeMobile(num) {
  const digits = String(num || "").replace(/\D/g, "");
  if (digits.length === 10) return "+91" + digits;
  if (digits.length === 12 && digits.startsWith("91")) return "+" + digits;
  if (String(num || "").startsWith("+")) return "+" + digits;
  return digits ? "+" + digits : "";
}

export function listEmployees() {
  return readJson("employees.json", DEFAULT_EMPLOYEES);
}

export function findEmployee({ email, mobile, uniqueId }) {
  const em = String(email || "").trim().toLowerCase();
  const mob = normalizeMobile(mobile);
  const uid = String(uniqueId || "").trim().toUpperCase();
  return listEmployees().find(
    (e) =>
      e.active &&
      e.email.toLowerCase() === em &&
      normalizeMobile(e.mobile) === mob &&
      e.uniqueId.toUpperCase() === uid
  );
}

export function upsertEmployee(emp) {
  const list = listEmployees();
  const uid = String(emp.uniqueId || "").trim().toUpperCase();
  const idx = list.findIndex((e) => e.uniqueId.toUpperCase() === uid);
  const record = {
    uniqueId: uid,
    name: String(emp.name || "").trim(),
    email: String(emp.email || "").trim().toLowerCase(),
    mobile: normalizeMobile(emp.mobile),
    role: emp.role === "admin" ? "admin" : "staff",
    active: emp.active !== false,
    createdAt: idx >= 0 ? list[idx].createdAt : new Date().toISOString(),
  };
  if (idx >= 0) list[idx] = record;
  else list.push(record);
  writeJson("employees.json", list);
  return record;
}

export function saveOtpChallenge(challenge) {
  const list = readJson("otp_challenges.json", []).filter((c) => Date.now() < c.expiresAt);
  list.push(challenge);
  writeJson("otp_challenges.json", list);
}

export function getOtpChallenge(challengeId) {
  const list = readJson("otp_challenges.json", []);
  return list.find((c) => c.challengeId === challengeId) || null;
}

export function updateOtpChallenge(challengeId, patch) {
  const list = readJson("otp_challenges.json", []);
  const idx = list.findIndex((c) => c.challengeId === challengeId);
  if (idx < 0) return null;
  list[idx] = { ...list[idx], ...patch };
  writeJson("otp_challenges.json", list);
  return list[idx];
}

export function listSessions() {
  return readJson("sessions.json", []);
}

export function saveSession(session) {
  const list = listSessions().filter((s) => !s.revoked && Date.now() < s.expiresAt);
  list.unshift(session);
  writeJson("sessions.json", list.slice(0, 200));
  return session;
}

export function findSession(tokenId) {
  return listSessions().find((s) => s.tokenId === tokenId) || null;
}

export function revokeSession(tokenId) {
  const list = listSessions();
  const idx = list.findIndex((s) => s.tokenId === tokenId);
  if (idx < 0) return false;
  list[idx].revoked = true;
  list[idx].revokedAt = new Date().toISOString();
  writeJson("sessions.json", list);
  return true;
}

export function appendAuditLog({ actor, action, detail, ip }) {
  const list = readJson("audit_logs.json", []);
  list.unshift({
    id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    actor: actor || "anonymous",
    action,
    detail: detail || "",
    ip: ip || "unknown",
  });
  writeJson("audit_logs.json", list.slice(0, 500));
}

export function listAuditLogs() {
  return readJson("audit_logs.json", []);
}

export function listAcceptances() {
  const dir = path.join(process.cwd(), "data", "acceptances");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => (b.receivedAt || "").localeCompare(a.receivedAt || ""));
}
