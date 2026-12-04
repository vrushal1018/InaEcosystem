import fs from "fs/promises";
import os from "os";
import path from "path";
import { sbDownloadFile } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(req, { params }) {
  const parts = (params?.path || []).map((p) => path.basename(String(p)));
  if (parts.length < 2) return new Response("Not found", { status: 404 });

  const ext = path.extname(parts[parts.length - 1]).toLowerCase();
  const mime =
    ext === ".png" ? "image/png" :
    ext === ".webp" ? "image/webp" :
    ext === ".pdf" ? "application/pdf" :
    "image/jpeg";

  const candidates = [
    path.join(os.tmpdir(), "isw-data", "public-uploads", ...parts),
    path.join(process.cwd(), "public", "uploads", ...parts),
  ];

  for (const filePath of candidates) {
    try {
      const buf = await fs.readFile(filePath);
      return new Response(buf, { headers: { "Content-Type": mime, "Cache-Control": "public, max-age=3600" } });
    } catch {
      // try next
    }
  }

  const sbBuf = await sbDownloadFile(`public/${parts.join("/")}`);
  if (sbBuf) {
    return new Response(sbBuf, { headers: { "Content-Type": mime, "Cache-Control": "public, max-age=3600" } });
  }

  return new Response("Not found", { status: 404 });
}
