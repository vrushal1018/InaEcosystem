import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { enhanceBoqAndContent } from "@/lib/enhancer";
import { getWritableDataDir } from "@/lib/storage";
import { sbDownloadFile } from "@/lib/supabase";

export const runtime = "nodejs";

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body) return Response.json({ error: "Bad request" }, { status: 400 });

  const safeBatch = String(body.batchId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const uploadDir = getWritableDataDir("uploads", safeBatch);
  let workbookBuffer = null;

  if (safeBatch && body.excelFilename) {
    const safeFile = path.basename(String(body.excelFilename));
    const filePath = path.join(uploadDir, safeFile);
    try {
      workbookBuffer = await fs.readFile(filePath);
    } catch {
      workbookBuffer = await sbDownloadFile(`uploads/${safeBatch}/${safeFile}`);
      if (!workbookBuffer) {
        return Response.json({ error: `Uploaded Excel file not found: ${safeFile}` }, { status: 404 });
      }
    }
  }

  const vendorWorkbooks = [];
  for (const v of body.vendorExcels || []) {
    if (!safeBatch || !v?.filename) continue;
    const safeVFile = path.basename(String(v.filename));
    try {
      const buf = await fs.readFile(path.join(uploadDir, safeVFile));
      vendorWorkbooks.push({ name: v.name || safeVFile.replace(/\.[^.]+$/, ""), buffer: buf });
    } catch {
      const sbBuf = await sbDownloadFile(`uploads/${safeBatch}/${safeVFile}`);
      if (sbBuf) {
        vendorWorkbooks.push({ name: v.name || safeVFile.replace(/\.[^.]+$/, ""), buffer: sbBuf });
      }
    }
  }

  // Compute content hash so unchanged sheets don't re-spend AI tokens
  const hasher = crypto.createHash("sha256");
  if (workbookBuffer) hasher.update(workbookBuffer);
  for (const vw of vendorWorkbooks) {
    hasher.update(vw.name || "");
    hasher.update(vw.buffer);
  }
  hasher.update(JSON.stringify(body.images || []));
  const contentHash = hasher.digest("hex");

  const cacheFile = safeBatch ? path.join(uploadDir, ".enhance_cache.json") : "";
  if (cacheFile && !body.force) {
    try {
      const cached = JSON.parse(await fs.readFile(cacheFile, "utf8"));
      if (cached.contentHash === contentHash && cached.result) {
        return Response.json({
          ok: true,
          alreadyEnhanced: true,
          message: "This sheet is already enhanced (no changes detected).",
          ...cached.result,
        });
      }
    } catch {
      // no cache yet
    }
  }

  const enhanced = await enhanceBoqAndContent({
    workbookBuffer,
    vendorWorkbooks,
    meta: body.meta || {},
    imageDescriptions: body.images || [],
  });

  if (cacheFile) {
    try {
      await fs.writeFile(cacheFile, JSON.stringify({ contentHash, enhancedAt: new Date().toISOString(), result: enhanced }), "utf8");
    } catch {
      // ignore cache write failure
    }
  }

  appendAuditLog({
    actor: session.uniqueId,
    action: "DATA_ENHANCED",
    detail: `Enhanced ${enhanced.lines.length} BOQ lines + ${enhanced.vendors.length} vendor sheet(s) via ${enhanced.aiProvider}`,
    ip: getClientIp(req),
  });

  return Response.json({ ok: true, alreadyEnhanced: false, ...enhanced });
}
