import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { getProposalAsync, saveProposalAsync } from "@/lib/proposals";
import { auditWorkbookMath, cleanText, enhanceBoqAndContent, normalizeUnit } from "@/lib/enhancer";
import { getWritableDataDir } from "@/lib/storage";
import { sbDownloadFile } from "@/lib/supabase";

export const runtime = "nodejs";

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const slug = String(body?.slug || "").trim();
  const instruction = String(body?.instruction || "Fix grammar, spelling, and standardize formatting.").trim();
  const fixCalculations = Boolean(
    body?.fixCalculations || /\b(calc|calculation|total|sum|amount|qty|rate|sync|mismatch|fee|fix)\b/i.test(instruction)
  );
  if (!slug) return Response.json({ error: "slug is required" }, { status: 400 });

  const data = await getProposalAsync(slug);
  if (!data) return Response.json({ error: "Proposal not found" }, { status: 404 });

  // Content-hash check: if sheet & lines haven't changed since last AI enhancement (and not a calculation check), skip AI call
  const contentHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ lines: data.lines, sections: data.sections, instruction }))
    .digest("hex");

  if (!fixCalculations && !body?.force && data.enhancedHash === contentHash) {
    return Response.json({
      ok: true,
      alreadyEnhanced: true,
      aiProvider: "cached (unchanged)",
      changesCount: 0,
      pageSizePreference: data.pageSizePreference || "A4",
      message: "This document is already enhanced — no changes detected since last run.",
      notes: [],
    });
  }

  let changesCount = 0;
  const notes = [];
  let lines = (data.lines || []).map((l) => [...l]);
  let sections = { ...(data.sections || {}) };
  let vendors = Array.isArray(data.vendors) ? data.vendors : [];
  let money = { ...(data.money || {}) };

  const calcReport = {
    outputTotalBefore: lines.reduce((s, l) => s + Number(l[6] || l[4] || 0) * Number(l[7] || l[5] || 0), 0),
    sheetTotal: null,
    sheetAudits: [],
    warnings: [],
    fixed: [],
  };

  // 1. Audit each uploaded Excel sheet INDIVIDUALLY (Primary + each Vendor)
  const srcBatch = data.sourceFiles?.batchId;
  const srcPrimary = data.sourceFiles?.primaryExcel;
  if (srcBatch && srcPrimary) {
    try {
      const safeB = String(srcBatch).replace(/[^a-zA-Z0-9_-]/g, "");
      const uploadDir = getWritableDataDir("uploads", safeB);
      let primaryBuf = null;
      try {
        primaryBuf = await fs.readFile(path.join(uploadDir, path.basename(srcPrimary)));
      } catch {
        primaryBuf = await sbDownloadFile(`uploads/${safeB}/${path.basename(srcPrimary)}`);
      }
      if (!primaryBuf) throw new Error(`Missing ${srcPrimary}`);
      const vendorWorkbooks = [];
      for (const v of data.sourceFiles?.vendorExcels || []) {
        try {
          const vb = await fs.readFile(path.join(uploadDir, path.basename(v.filename)));
          vendorWorkbooks.push({ name: v.name, filename: v.filename, buffer: vb });
        } catch {
          const sbVb = await sbDownloadFile(`uploads/${safeB}/${path.basename(v.filename)}`);
          if (sbVb) vendorWorkbooks.push({ name: v.name, filename: v.filename, buffer: sbVb });
        }
      }

      const parsed = await enhanceBoqAndContent({ workbookBuffer: primaryBuf, vendorWorkbooks });
      const primaryAudit = auditWorkbookMath(primaryBuf, { sheetLabel: data.primaryLabel || "Primary Sheet" });
      primaryAudit.filename = srcPrimary;
      primaryAudit.outputTotal = Math.round(calcReport.outputTotalBefore);
      calcReport.sheetTotal = parsed.totalRecommended;
      calcReport.sheetAudits.push(primaryAudit);

      // Audit each vendor sheet independently (its own rows, sub-totals, and grand total)
      for (let vi = 0; vi < vendorWorkbooks.length; vi++) {
        const vw = vendorWorkbooks[vi];
        const vAudit = auditWorkbookMath(vw.buffer, { sheetLabel: vw.name });
        vAudit.filename = vw.filename;
        vAudit.outputTotal = Math.round(vendors[vi]?.total ?? 0);
        calcReport.sheetAudits.push(vAudit);
      }

      const diffFromSheet = Math.abs(calcReport.outputTotalBefore - parsed.totalRecommended);
      if (diffFromSheet > 1 || lines.length !== parsed.lines.length) {
        calcReport.warnings.push(
          `Primary output (${lines.length} items, ₹${Math.round(calcReport.outputTotalBefore).toLocaleString("en-IN")}) differs from uploaded Excel (${parsed.lines.length} items, ₹${Math.round(parsed.totalRecommended).toLocaleString("en-IN")}).`
        );
        if (fixCalculations) {
          lines = parsed.lines;
          sections = parsed.sections;
          vendors = parsed.vendors;
          money.contractValue = parsed.totalRecommended;
          changesCount++;
          calcReport.fixed.push(`Re-synced ${lines.length} BOQ lines and set contract value to ₹${Math.round(parsed.totalRecommended).toLocaleString("en-IN")}.`);
        }
      }
    } catch (e) {
      notes.push(`Could not re-read source Excel (${e.message}).`);
    }
  } else {
    calcReport.warnings.push("No source Excel attached to this older proposal — re-publish from /panel to enable Excel sheet audit.");
  }

  // Check for duplicate fee vs Professional Fees section
  const hasFeeSection = Object.values(sections).some((s) => /professional\s*fee|consultancy/i.test(String(s)));
  if (hasFeeSection && Number(money.fee || 0) > 0) {
    calcReport.warnings.push(`Section already includes Professional Fees, and an extra fixed fee of ₹${Math.round(money.fee).toLocaleString("en-IN")} is also set.`);
    if (fixCalculations) {
      money.fee = 0;
      changesCount++;
      calcReport.fixed.push("Set extra consultancy fee to ₹0 to avoid double-counting.");
    }
  }

  // Check if contractValue doesn't match line sum
  const currentLineSum = lines.reduce((s, l) => s + Number(l[6] || l[4] || 0) * Number(l[7] || l[5] || 0), 0);
  if (Math.abs(Number(money.contractValue || 0) - currentLineSum) > 1) {
    calcReport.warnings.push(`Contract value (₹${Math.round(money.contractValue || 0).toLocaleString("en-IN")}) differs from line items sum (₹${Math.round(currentLineSum).toLocaleString("en-IN")}).`);
    if (fixCalculations) {
      money.contractValue = currentLineSum;
      changesCount++;
      calcReport.fixed.push(`Updated contract value to ₹${Math.round(currentLineSum).toLocaleString("en-IN")}.`);
    }
  }

  // 2. Deterministic text/unit cleanup on every line
  for (let i = 0; i < lines.length; i++) {
    const origItem = lines[i][1];
    const origLoc = lines[i][2];
    const origUnit = lines[i][3];
    const fixedItem = cleanText(origItem, { capitalizeFirst: true });
    const fixedLoc = cleanText(origLoc, { capitalizeFirst: true });
    const fixedUnit = normalizeUnit(origUnit);
    if (fixedItem !== origItem || fixedLoc !== origLoc || fixedUnit !== origUnit) {
      lines[i][1] = fixedItem;
      lines[i][2] = fixedLoc;
      lines[i][3] = fixedUnit;
      changesCount++;
    }
  }

  let aiProvider = "built-in-rules";
  const apiKey = process.env.GEMINI_API_KEY;
  const copilotEndpoint = process.env.COPILOT_ENDPOINT || process.env.AZURE_OPENAI_ENDPOINT;
  const copilotKey = process.env.COPILOT_API_KEY || process.env.AZURE_OPENAI_API_KEY;

  const applyPatches = (patches) => {
    for (const p of patches) {
      if (!lines[p.i]) continue;
      if (p.item && p.item !== lines[p.i][1]) {
        lines[p.i][1] = String(p.item).trim();
        changesCount++;
      }
      if (p.location && p.location !== lines[p.i][2]) {
        lines[p.i][2] = String(p.location).trim();
        changesCount++;
      }
      if (fixCalculations) {
        if (typeof p.qty === "number" && Number.isFinite(p.qty) && p.qty >= 0 && p.qty !== lines[p.i][6]) {
          lines[p.i][4] = p.qty;
          lines[p.i][6] = p.qty;
          changesCount++;
          calcReport.fixed.push(`Row ${p.i + 1} qty → ${p.qty}`);
        }
        if (typeof p.rate === "number" && Number.isFinite(p.rate) && p.rate >= 0 && p.rate !== lines[p.i][7]) {
          lines[p.i][5] = p.rate;
          lines[p.i][7] = p.rate;
          changesCount++;
          calcReport.fixed.push(`Row ${p.i + 1} rate → ₹${p.rate}`);
        }
      }
    }
  };

  if (lines.length > 0 && ((copilotEndpoint && copilotKey) || apiKey)) {
    const payload = JSON.stringify(
      lines.slice(0, 120).map((l, i) => ({ i, item: l[1], location: l[2], unit: l[3], qty: l[6], rate: l[7] }))
    );
    const prompt = `You are an interior design BOQ editor and quantity surveyor for Ina SpaceWorks.
User instruction: "${instruction}"
${fixCalculations ? "You may also fix qty or rate if explicitly requested by the user instruction or clearly erroneous." : "Do NOT alter qty or rate."}
Return ONLY a strict JSON array of changed rows: [{"i":index,"item":"...","location":"..."}] (include "qty" and "rate" numbers only if changed).
Rows:
${payload}`;

    try {
      if (copilotEndpoint && copilotKey) {
        const deployment = process.env.COPILOT_DEPLOYMENT || "gpt-4o";
        const apiVer = process.env.COPILOT_API_VERSION || "2024-08-01-preview";
        const base = copilotEndpoint.replace(/\/$/, "");
        const url = base.includes("/chat/completions")
          ? base
          : `${base}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVer)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "api-key": copilotKey },
          body: JSON.stringify({ temperature: 0.2, messages: [{ role: "user", content: prompt }] }),
        });
        if (resp.ok) {
          const json = await resp.json();
          const text = json.choices?.[0]?.message?.content || "";
          const match = text.match(/\[[\s\S]*\]/);
          if (match) {
            applyPatches(JSON.parse(match[0]));
            aiProvider = "microsoft-copilot";
          }
        }
      } else if (apiKey) {
        const geminiModels = ["gemini-flash-latest", "gemini-3.5-flash", "gemini-3-flash-preview", "gemini-flash-lite-latest"];
        for (const gm of geminiModels) {
          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent?key=${apiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.2 },
              }),
            }
          );
          if (resp.ok) {
            const json = await resp.json();
            const text = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
            const match = text.match(/\[[\s\S]*\]/);
            if (match) {
              applyPatches(JSON.parse(match[0]));
            }
            aiProvider = gm;
            break;
          }
        }
        if (aiProvider === "built-in-rules") {
          notes.push("Gemini models unavailable right now; applied built-in rules.");
        }
      }
    } catch (e) {
      notes.push(`AI call skipped (${e.message}); applied built-in rules.`);
    }
  }

  calcReport.outputTotalAfter = lines.reduce((s, l) => s + Number(l[6] || l[4] || 0) * Number(l[7] || l[5] || 0), 0);

  const nextHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ lines, sections, instruction }))
    .digest("hex");

  const updated = {
    ...data,
    sections,
    lines,
    vendors,
    money,
    pageSizePreference: body.pageSizePreference === "A3" ? "A3" : body.pageSizePreference === "A4" ? "A4" : data.pageSizePreference || "A4",
    enhancedHash: nextHash,
    lastEnhancedAt: new Date().toISOString(),
  };

  await saveProposalAsync(updated);

  appendAuditLog({
    actor: session.uniqueId,
    action: "PROPOSAL_AI_ENHANCED",
    detail: `Enhanced /p/${slug} via ${aiProvider} (${changesCount} changes, fixCalc=${fixCalculations})`,
    ip: getClientIp(req),
  });

  return Response.json({
    ok: true,
    aiProvider,
    changesCount,
    pageSizePreference: updated.pageSizePreference,
    calcReport,
    notes,
  });
}
