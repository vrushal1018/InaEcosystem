import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { getWritableDataDir } from "@/lib/storage";
import { sbUploadFile } from "@/lib/supabase";

export const runtime = "nodejs";

function classifyDocType(filename, mime) {
  const ext = path.extname(filename || "").toLowerCase();
  if ([".xlsx", ".xls", ".csv"].includes(ext) || /spreadsheet|excel|csv/.test(mime || "")) return "excel";
  if (ext === ".pdf" || mime === "application/pdf") return "pdf";
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext) || (mime || "").startsWith("image/")) return "image";
  return "other";
}

export async function POST(req) {
  try {
    const session = getCurrentSession();
    if (!session) return Response.json({ error: "Unauthorized — please sign in again." }, { status: 401 });

    const form = await req.formData();
    const files = form.getAll("files");
    if (!files.length) return Response.json({ error: "No files uploaded" }, { status: 400 });

    const batchId = form.get("batchId") || crypto.randomUUID().slice(0, 8);
    const uploadDir = getWritableDataDir("uploads", String(batchId).replace(/[^a-zA-Z0-9_-]/g, ""));
    await fs.mkdir(uploadDir, { recursive: true });

  const uploaded = [];
  for (const file of files) {
    if (!file || typeof file.arrayBuffer !== "function") continue;
    const safeName = path.basename(file.name || "file").replace(/[^a-zA-Z0-9._-]/g, "_");
    const buf = Buffer.from(await file.arrayBuffer());
    const dest = path.join(uploadDir, safeName);
    await fs.writeFile(dest, buf);
    await sbUploadFile(`uploads/${String(batchId).replace(/[^a-zA-Z0-9_-]/g, "")}/${safeName}`, buf, file.type || "application/octet-stream");
    const docType = classifyDocType(safeName, file.type);
    uploaded.push({
      id: crypto.randomUUID().slice(0, 8),
      batchId,
      name: safeName,
      originalName: file.name,
      size: buf.length,
      mime: file.type || "application/octet-stream",
      docType,
      description: docType === "image" ? safeName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ") : "",
      category: docType === "image" ? "3d-view" : docType === "pdf" ? "2d-drawing" : docType,
    });
  }

  appendAuditLog({
    actor: session.uniqueId,
    action: "FILES_UPLOADED",
    detail: `Batch ${batchId}: ${uploaded.length} file(s) [${uploaded.map((u) => u.docType).join(", ")}]`,
    ip: getClientIp(req),
  });

  return Response.json({ ok: true, batchId, files: uploaded });
  } catch (e) {
    console.error("upload error:", e);
    return Response.json({ error: e.message || "Upload failed" }, { status: 500 });
  }
}
