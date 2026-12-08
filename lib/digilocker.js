import fs from "fs";
import path from "path";
import crypto from "crypto";
import { getWritableDataDir } from "./storage";
import { isSupabaseConfigured, sbDownloadFile, sbUploadFile } from "./supabase";

export const DIGILOCKER_DOCS = [
  { id: "aadhaar", label: "Aadhaar", issuer: "UIDAI" },
  { id: "pan", label: "PAN", issuer: "Income Tax Department" },
  { id: "esign", label: "Digital Signature", issuer: "eSign / DigiLocker" },
];

const DEFAULT_CONFIG = {
  requiredDocs: ["aadhaar", "pan", "esign"],
  minRequired: 2,
  updatedAt: "2026-12-08T00:00:00.000Z",
};

function configPath() {
  return path.join(getWritableDataDir("digilocker"), "config.json");
}

export function getDigiLockerConfig() {
  try {
    const p = configPath();
    if (fs.existsSync(p)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(p, "utf8")) };
    }
  } catch {
    // fallback
  }
  return DEFAULT_CONFIG;
}

export function saveDigiLockerConfig(cfg) {
  const allowed = new Set(DIGILOCKER_DOCS.map((d) => d.id));
  const requiredDocs = Array.isArray(cfg.requiredDocs)
    ? cfg.requiredDocs.filter((d) => allowed.has(d))
    : DEFAULT_CONFIG.requiredDocs;
  const minRequired = Math.max(1, Math.min(requiredDocs.length || 1, Number(cfg.minRequired || 2)));
  const next = {
    requiredDocs: requiredDocs.length ? requiredDocs : DEFAULT_CONFIG.requiredDocs,
    minRequired,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(configPath(), JSON.stringify(next, null, 2), "utf8");
  return next;
}

export function isRealDigiLockerConfigured() {
  return Boolean(process.env.DIGILOCKER_CLIENT_ID && process.env.DIGILOCKER_CLIENT_SECRET);
}

export function validateSubmittedDocs(docs = [], cfg = getDigiLockerConfig()) {
  const requiredSet = new Set(cfg.requiredDocs || ["aadhaar", "pan", "esign"]);
  const validDocs = (docs || []).filter((d) => requiredSet.has(d.type) && d.verified !== false);
  const uniqueTypes = [...new Set(validDocs.map((d) => d.type))];
  const missing = [...requiredSet].filter((t) => !uniqueTypes.includes(t));
  const ok = uniqueTypes.length >= (cfg.minRequired || 2);
  return { ok, metCount: uniqueTypes.length, minRequired: cfg.minRequired || 2, uniqueTypes, missing, validDocs };
}

export async function saveDigiLockerSubmission(submission, files = []) {
  const dir = getWritableDataDir("digilocker", "submissions");
  const subDir = path.join(dir, submission.id);
  fs.mkdirSync(subDir, { recursive: true });

  const savedDocs = [];
  for (const f of files) {
    const safeName = path.basename(f.filename || `${f.type}.pdf`).replace(/[^a-zA-Z0-9._-]/g, "_");
    const buf = Buffer.isBuffer(f.buffer) ? f.buffer : Buffer.from(f.buffer || "");
    fs.writeFileSync(path.join(subDir, safeName), buf);
    if (isSupabaseConfigured()) {
      await sbUploadFile(`digilocker/${submission.id}/${safeName}`, buf, f.mime || "application/pdf");
    }
    savedDocs.push({
      type: f.type,
      label: f.label,
      issuer: f.issuer,
      uri: f.uri || `digilocker://${f.type}/${submission.id}`,
      filename: safeName,
      mime: f.mime || "application/pdf",
      size: buf.length,
      verified: true,
    });
  }

  const record = { ...submission, documents: savedDocs };
  fs.writeFileSync(path.join(dir, `${submission.id}.json`), JSON.stringify(record, null, 2), "utf8");
  if (isSupabaseConfigured()) {
    await sbUploadFile(
      `digilocker/${submission.id}/metadata.json`,
      Buffer.from(JSON.stringify(record, null, 2)),
      "application/json"
    );
  }
  return record;
}

export async function getDigiLockerSubmission(submissionId) {
  if (!submissionId || !/^[a-zA-Z0-9_-]+$/.test(submissionId)) return null;
  const dir = getWritableDataDir("digilocker", "submissions");
  const metaPath = path.join(dir, `${submissionId}.json`);
  if (fs.existsSync(metaPath)) {
    return JSON.parse(fs.readFileSync(metaPath, "utf8"));
  }
  if (isSupabaseConfigured()) {
    const buf = await sbDownloadFile(`digilocker/${submissionId}/metadata.json`);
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

export async function getDigiLockerAttachmentBuffers(submissionId) {
  const sub = await getDigiLockerSubmission(submissionId);
  if (!sub) return [];
  const dir = getWritableDataDir("digilocker", "submissions", submissionId);
  const out = [];
  for (const d of sub.documents || []) {
    let buf = null;
    const localFile = path.join(dir, path.basename(d.filename));
    if (fs.existsSync(localFile)) {
      buf = fs.readFileSync(localFile);
    } else if (isSupabaseConfigured()) {
      buf = await sbDownloadFile(`digilocker/${submissionId}/${path.basename(d.filename)}`);
    }
    if (buf) {
      out.push({ filename: `DigiLocker_${d.type.toUpperCase()}_${d.filename}`, content: buf, doc: d });
    }
  }
  return out;
}

export async function updateDigiLockerDecision(submissionId, { decision, remarks, adminId }) {
  const sub = await getDigiLockerSubmission(submissionId);
  if (!sub) return null;
  const updated = {
    ...sub,
    adminDecision: decision, // verified | rejected | request_more
    adminRemarks: remarks || "",
    reviewedBy: adminId || "admin",
    reviewedAt: new Date().toISOString(),
  };
  const dir = getWritableDataDir("digilocker", "submissions");
  fs.writeFileSync(path.join(dir, `${submissionId}.json`), JSON.stringify(updated, null, 2), "utf8");
  if (isSupabaseConfigured()) {
    await sbUploadFile(
      `digilocker/${submissionId}/metadata.json`,
      Buffer.from(JSON.stringify(updated, null, 2)),
      "application/json"
    );
  }
  return updated;
}

export function listDigiLockerSubmissions() {
  const dir = getWritableDataDir("digilocker", "submissions");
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
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

export function buildSandboxDocPdf(docMeta, holderName, slug) {
  // Minimal valid single-page PDF summarizing the verified DigiLocker document
  const textLines = [
    "DIGILOCKER VERIFIED DOCUMENT RECORD",
    `Document: ${docMeta.label} (${docMeta.issuer})`,
    `Holder: ${holderName || "Authorized User"}`,
    `Proposal: ${slug}`,
    `Verification: Authorized via DigiLocker`,
    `Timestamp: ${new Date().toISOString()}`,
    `Ref: ${crypto.randomUUID()}`,
  ];
  const stream = [
    "BT",
    "/F1 12 Tf",
    "50 750 Td",
    "18 TL",
    ...textLines.map((l) => `(${l.replace(/[()\\]/g, "")}) Tj T*`),
    "ET",
  ].join("\n");
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += obj + "\n";
  }
  const xrefPos = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}
