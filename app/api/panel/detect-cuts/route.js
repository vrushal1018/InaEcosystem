import { getCurrentSession } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ ok: false, cuts: [], reason: "GEMINI_API_KEY not configured" });
  }

  const body = await req.json().catch(() => null);
  if (!body?.imageBase64) {
    return Response.json({ error: "imageBase64 is required" }, { status: 400 });
  }

  const mode = body.mode === "3d" ? "3d" : "2d";
  const hints = Array.isArray(body.roomHints) && body.roomHints.length
    ? `Known rooms/areas from BOQ: ${body.roomHints.join(", ")}.`
    : "";
  const angleReq = body.anglePrompt
    ? `Requested viewpoints/angles: ${String(body.anglePrompt).trim()}.`
    : "Include viewpoints inside every room, from the door/entry looking into each room, and towards key walls/windows.";

  const prompt =
    mode === "2d"
      ? `You are analyzing an interior design 2D floor plan image. Identify each distinct room or functional zone (e.g. Living room, Dining and entrance, Master/S&D bedroom and bath, Kids' bedroom, Mom's bedroom, Kitchen, Utility, Bathroom). ${hints}
Return ONLY a strict JSON array of objects with normalized coordinates on a 0-1000 scale:
[{"room":"Room name","angle":"2D Plan","description":"Detail from the final plan","box":[ymin,xmin,ymax,xmax]}]
Include 3 to 8 meaningful room cutouts that tightly frame each room (including a little wall context).`
      : `You are analyzing an interior design 3D image (which may be a 3D top-view / isometric floor plan of the whole flat, OR a multi-panel 3D render sheet, OR a wide interior render).
${hints}
${angleReq}
For a 3D top-view / isometric plan, cut out:
1) Inside every room (tightly framing each room's interior), AND
2) From-door / entry transition cutouts (framing the doorway/entry looking into each room) and key wall/window zones.
For a multi-panel 3D sheet, cut out each panel and label its room and camera angle.
Return ONLY a strict JSON array of objects with normalized coordinates on a 0-1000 scale:
[{"room":"Room name","angle":"From door to room | Inside room | Towards window | Overview","description":"Short angle caption","box":[ymin,xmin,ymax,xmax]}]
Include 4 to 10 meaningful cutouts.`;

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: body.mimeType || "image/jpeg",
                    data: body.imageBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.1 },
        }),
      }
    );

    if (!resp.ok) {
      return Response.json({ ok: false, cuts: [], reason: `Gemini HTTP ${resp.status}` });
    }

    const json = await resp.json();
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) {
      return Response.json({ ok: false, cuts: [], reason: "No bounding boxes returned" });
    }

    const parsed = JSON.parse(match[0]);
    const cuts = parsed
      .filter((c) => Array.isArray(c?.box) && c.box.length === 4)
      .map((c, idx) => ({
        room: String(c.room || `Section ${idx + 1}`).trim(),
        angle: String(c.angle || (mode === "2d" ? "2D Plan" : "Inside room")).trim(),
        description: String(c.description || (mode === "2d" ? "Detail from the final plan" : "3D view")).trim(),
        box: c.box.map((n) => Math.max(0, Math.min(1000, Number(n) || 0))),
      }))
      .filter((c) => c.box[2] - c.box[0] > 100 && c.box[3] - c.box[1] > 100);

    return Response.json({ ok: cuts.length > 0, cuts, provider: "gemini-2.5-flash" });
  } catch (e) {
    return Response.json({ ok: false, cuts: [], reason: e.message });
  }
}
