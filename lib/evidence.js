import fs from "fs";
import path from "path";
import crypto from "crypto";
import { getWritableDataDir } from "@/lib/storage";
import { appendAuditLog } from "@/lib/db";
import { isSupabaseConfigured, sbDownloadFile, sbUploadFile } from "@/lib/supabase";

function safeSlug(slug) {
  return String(slug || "unknown").replace(/[^a-zA-Z0-9_-]/g, "_");
}

function getChainsDir() {
  const dir = getWritableDataDir("evidence", "chains");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getBackupsDir() {
  const dir = getWritableDataDir("evidence", "backups");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getCertificatesDir() {
  const dir = getWritableDataDir("evidence", "certificates");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function canonicalStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalStringify).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalStringify(value[k])).join(",") + "}";
}

export function sha256Hex(input) {
  return crypto.createHash("sha256").update(typeof input === "string" ? input : canonicalStringify(input)).digest("hex");
}

export function computeProposalSha256({ proposal, state = null, totals = null }) {
  const snapshot = {
    slug: proposal?.slug || "",
    ref: proposal?.ref || "",
    rev: String(proposal?.rev || "1"),
    date: proposal?.date || "",
    client: {
      name: proposal?.client?.name || "",
      email: proposal?.client?.email || "",
      mobile: proposal?.client?.mobile || "",
    },
    project: {
      title: proposal?.project?.title || "",
      site: proposal?.project?.site || "",
      role: proposal?.project?.role || "",
    },
    money: proposal?.money || {},
    terms: proposal?.terms || [],
    matrix: proposal?.matrix || null,
    selectedState: state || null,
    totals: totals || null,
  };
  return sha256Hex(snapshot);
}

function computeEventHash(coreEvent) {
  return sha256Hex({
    eventId: coreEvent.eventId,
    seq: coreEvent.seq,
    slug: coreEvent.slug,
    ref: coreEvent.ref,
    rev: coreEvent.rev,
    action: coreEvent.action,
    actor: coreEvent.actor,
    timestamp: coreEvent.timestamp,
    ip: coreEvent.ip,
    userAgent: coreEvent.userAgent,
    detail: coreEvent.detail,
    metadata: coreEvent.metadata || {},
    prevHash: coreEvent.prevHash,
  });
}

function parseJsonl(raw) {
  return String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export async function getProposalAuditChain(slug) {
  const safe = safeSlug(slug);
  const chainFile = path.join(getChainsDir(), `${safe}.jsonl`);
  if (fs.existsSync(chainFile)) {
    return parseJsonl(fs.readFileSync(chainFile, "utf8"));
  }
  const backupFile = path.join(getBackupsDir(), `${safe}.backup.jsonl`);
  if (fs.existsSync(backupFile)) {
    return parseJsonl(fs.readFileSync(backupFile, "utf8"));
  }
  if (isSupabaseConfigured()) {
    const buf = await sbDownloadFile(`evidence/${safe}.jsonl`);
    if (buf) return parseJsonl(buf.toString("utf8"));
  }
  return [];
}

export async function verifyProposalAuditChain(slug) {
  const events = await getProposalAuditChain(slug);
  let expectedPrev = "GENESIS";
  let brokenAtSeq = null;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const expectedHash = computeEventHash(ev);
    if (ev.seq !== i + 1 || ev.prevHash !== expectedPrev || ev.eventHash !== expectedHash) {
      brokenAtSeq = ev.seq ?? i + 1;
      break;
    }
    expectedPrev = ev.eventHash;
  }

  return {
    slug,
    valid: brokenAtSeq === null,
    totalEvents: events.length,
    brokenAtSeq,
    headHash: events.length ? events[events.length - 1].eventHash : "GENESIS",
    events,
  };
}

export async function appendProposalAuditEvent({
  slug,
  ref = "",
  rev = "1",
  action,
  actor = "system",
  ip = "unknown",
  userAgent = "unknown",
  detail = "",
  metadata = {},
}) {
  const safe = safeSlug(slug);
  const existing = await getProposalAuditChain(safe);
  const seq = existing.length + 1;
  const prevHash = existing.length ? existing[existing.length - 1].eventHash : "GENESIS";
  const timestamp = new Date().toISOString();
  const coreEvent = {
    eventId: crypto.randomUUID(),
    seq,
    slug: String(slug || safe),
    ref: String(ref || ""),
    rev: String(rev || "1"),
    action: String(action || "EVENT"),
    actor: String(actor || "system"),
    timestamp,
    timestampIst: new Date(timestamp).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }),
    ip: String(ip || "unknown"),
    userAgent: String(userAgent || "unknown").slice(0, 320),
    detail: String(detail || ""),
    metadata: metadata || {},
    prevHash,
  };
  const eventHash = computeEventHash(coreEvent);
  const record = { ...coreEvent, eventHash };
  const line = JSON.stringify(record) + "\n";

  // Append-only primary log + independent append-only backup
  const chainFile = path.join(getChainsDir(), `${safe}.jsonl`);
  const backupFile = path.join(getBackupsDir(), `${safe}.backup.jsonl`);
  fs.appendFileSync(chainFile, line, "utf8");
  fs.appendFileSync(backupFile, line, "utf8");

  if (isSupabaseConfigured()) {
    const fullContent = fs.readFileSync(chainFile, "utf8");
    await sbUploadFile(`evidence/${safe}.jsonl`, Buffer.from(fullContent, "utf8"), "application/x-ndjson");
  }

  // Mirror into central security audit log as well
  try {
    appendAuditLog({
      actor: record.actor,
      action: record.action,
      detail: `[${record.slug} #${record.seq} sha256:${record.eventHash.slice(0, 12)}] ${record.detail}`,
      ip: record.ip,
    });
  } catch {
    // Non-fatal mirror
  }

  return record;
}

export async function saveAcceptanceCertificate(cert) {
  const txnId = safeSlug(cert?.transactionId || `TXN-${Date.now()}`);
  const certFile = path.join(getCertificatesDir(), `${txnId}.json`);
  const backupFile = path.join(getBackupsDir(), `${txnId}.cert.json`);
  const payload = JSON.stringify(cert, null, 2);

  // Write-once ('wx') prevents silent overwriting of an existing certificate
  fs.writeFileSync(certFile, payload, { encoding: "utf8", flag: "wx" });
  fs.writeFileSync(backupFile, payload, { encoding: "utf8", flag: "wx" });

  if (isSupabaseConfigured()) {
    await sbUploadFile(`certificates/${txnId}.json`, Buffer.from(payload, "utf8"), "application/json");
  }
  return cert;
}

export async function getAcceptanceCertificate(transactionId) {
  const txnId = safeSlug(transactionId);
  const certFile = path.join(getCertificatesDir(), `${txnId}.json`);
  if (fs.existsSync(certFile)) {
    try {
      return JSON.parse(fs.readFileSync(certFile, "utf8"));
    } catch {
      return null;
    }
  }
  if (isSupabaseConfigured()) {
    const buf = await sbDownloadFile(`certificates/${txnId}.json`);
    if (buf) {
      try {
        return JSON.parse(buf.toString("utf8"));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function listAcceptanceCertificates() {
  const dir = getCertificatesDir();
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
    .sort((a, b) => (b.serverTimestamp || "").localeCompare(a.serverTimestamp || ""));
}
