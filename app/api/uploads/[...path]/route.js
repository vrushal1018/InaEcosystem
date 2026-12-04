import fs from "fs/promises";
import os from "os";
import path from "path";

export const runtime = "nodejs";

export async function GET(req, { params }) {
  const parts = (params?.path || []).map((p) => path.basename(String(p)));
  if (parts.length < 2) return new Response("Not found", { status: 404 });

  const candidates = [
    path.join(os.tmpdir(), "isw-data", "public-uploads", ...parts),
    path.join(process.cwd(), "public", "uploads", ...parts),
  ];

  for (const filePath of candidates) {
    try {
      const buf = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const mime =
        ext === ".png" ? "image/png" :
        ext === ".webp" ? "image/webp" :
        ext === ".pdf" ? "application/pdf" :
        "image/jpeg";
      return new Response(buf, { headers: { "Content-Type": mime, "Cache-Control": "public, max-age=3600" } });
    } catch {
      // try next
    }
  }
  return new Response("Not found", { status: 404 });
}
