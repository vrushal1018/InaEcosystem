import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";

export const runtime = "nodejs";

const MODELS = [
  "gemini-3.1-flash-image",
  "gemini-2.5-flash-image",
  "gemini-3.1-flash-lite-image",
  "gemini-3-pro-image",
];

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "GEMINI_API_KEY is not configured in .env" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const safeBatch = String(body?.batchId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const safeFile = path.basename(String(body?.filename || ""));
  if (!safeBatch || !safeFile) {
    return Response.json({ error: "batchId and filename are required" }, { status: 400 });
  }

  const srcPath = path.join(process.cwd(), "data", "uploads", safeBatch, safeFile);
  let imgBuf;
  try {
    imgBuf = await fs.readFile(srcPath);
  } catch {
    return Response.json({ error: `Source image not found: ${safeFile}` }, { status: 404 });
  }

  const ext = path.extname(safeFile).toLowerCase();
  const mimeType = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  const room = String(body?.room || "Living room").trim();
  const angle = String(body?.angle || "From door to room").trim();
  const desc = String(body?.description || "").trim();

  const prompt = `Convert this architectural 2D / top-view room layout into a photorealistic eye-level 3D interior design photograph.
Room: ${room}.
Camera viewpoint: ${angle}${desc ? ` (${desc})` : ""}.
Strictly follow the wall layout, doorway position, window position, and furniture arrangement shown in the attached plan.
Style: Warm modern Indian luxury apartment interior, natural daylight, clean carpentry, soft indirect ceiling lighting, architectural interior photography, 4:3 framing.`;

  let generated = null;
  let usedModel = "";
  const errors = [];

  for (const model of MODELS) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType, data: imgBuf.toString("base64") } },
                ],
              },
            ],
            generationConfig: { responseModalities: ["IMAGE"] },
          }),
        }
      );

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => "");
        errors.push(`${model}: HTTP ${resp.status} ${errBody.slice(0, 120)}`);
        continue;
      }

      const json = await resp.json();
      const parts = json.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p.inlineData?.data);
      if (imgPart?.inlineData?.data) {
        generated = imgPart.inlineData;
        usedModel = model;
        break;
      }
      errors.push(`${model}: no image returned`);
    } catch (e) {
      errors.push(`${model}: ${e.message}`);
    }
  }

  if (!generated) {
    return Response.json(
      { error: `Could not generate eye-level 3D render (${errors.join(" | ") || "unknown error"}).` },
      { status: 502 }
    );
  }

  const outExt = generated.mimeType === "image/jpeg" ? ".jpg" : ".png";
  const safeRoom = room.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20) || "room";
  const outId = crypto.randomUUID().slice(0, 8);
  const outName = `eye3d_${safeRoom}_${outId}${outExt}`;
  const outBuf = Buffer.from(generated.data, "base64");
  const outPath = path.join(process.cwd(), "data", "uploads", safeBatch, outName);
  await fs.writeFile(outPath, outBuf);

  appendAuditLog({
    actor: session.uniqueId,
    action: "EYE_LEVEL_3D_GENERATED",
    detail: `Generated ${outName} for ${room} (${angle}) via ${usedModel}`,
    ip: getClientIp(req),
  });

  return Response.json({
    ok: true,
    model: usedModel,
    file: {
      id: outId,
      batchId: safeBatch,
      name: outName,
      originalName: `${room} (${angle}).png`,
      size: outBuf.length,
      mime: generated.mimeType || "image/png",
      docType: "image",
      category: "3d-view",
      room,
      angle,
      description: desc && desc !== "Detail from the final plan" ? desc : `${angle} view`,
      previewUrl: `data:${generated.mimeType || "image/png"};base64,${generated.data}`,
    },
  });
}
