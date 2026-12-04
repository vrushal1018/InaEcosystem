import * as XLSX from "xlsx";

const UNIT_MAP = {
  sqft: "sq.ft",
  "sq.ft.": "sq.ft",
  "sq ft": "sq.ft",
  sft: "sq.ft",
  rft: "r.ft",
  "r.ft.": "r.ft",
  "r ft": "r.ft",
  no: "nos",
  "no.": "nos",
  nos: "nos",
  "nos.": "nos",
  unit: "nos",
  units: "nos",
  ls: "L.S.",
  "l.s": "L.S.",
  lumpsum: "L.S.",
  "lump sum": "L.S.",
  pt: "pts",
  pts: "pts",
  point: "pts",
  points: "pts",
};

const GRAMMAR_FIXES = [
  [/\bdismentling\b/gi, "dismantling"],
  [/\bdismanteling\b/gi, "dismantling"],
  [/\bcarpentary\b/gi, "carpentry"],
  [/\belectical\b/gi, "electrical"],
  [/\bpumbing\b/gi, "plumbing"],
  [/\bfitting\s+and\s+accesories\b/gi, "fittings & accessories"],
  [/\baccesories\b/gi, "accessories"],
  [/\bceilling\b/gi, "ceiling"],
  [/\bfalse\s+ceilling\b/gi, "false ceiling"],
  [/\bwardrob\b/gi, "wardrobe"],
  [/\bkitchn\b/gi, "kitchen"],
  [/\blivng\b/gi, "living"],
  [/\bbathrom\b/gi, "bathroom"],
  [/\bpakaging\b/gi, "packaging"],
  [/\bcleening\b/gi, "cleaning"],
];

export function cleanText(str, { capitalizeFirst = false } = {}) {
  let s = String(str || "")
    .replace(/\r?\n+/g, " — ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
  for (const [rx, rep] of GRAMMAR_FIXES) {
    s = s.replace(rx, rep);
  }
  if (capitalizeFirst && s.length > 0) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s;
}

export function normalizeUnit(u) {
  const raw = String(u || "").trim();
  if (!raw) return "L.S.";
  const key = raw.toLowerCase();
  return UNIT_MAP[key] || raw;
}

function toNum(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String(v ?? "").replace(/[₹,\s]/g, "").trim();
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function hasValue(v) {
  return String(v ?? "").trim() !== "";
}

export function parseBoqWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: "buffer" });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
  return { sheetName, sheetCount: wb.SheetNames.length, rows };
}

function detectHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const joined = rows[i].map((c) => String(c).toLowerCase()).join(" ");
    if (
      (joined.includes("item") || joined.includes("description") || joined.includes("particular")) &&
      (joined.includes("qty") || joined.includes("rate") || joined.includes("unit"))
    ) {
      return i;
    }
  }
  return 0;
}

function mapColumns(headerRow) {
  const findIdx = (patterns) =>
    headerRow.findIndex((cell) => patterns.some((rx) => rx.test(String(cell).toLowerCase().trim())));

  return {
    sr: findIdx([/^sr\.?\s*no\.?$/, /^s\.?\s*no\.?$/, /^#$/, /^no\.?$/]),
    section: findIdx([/^sec/, /section/, /^cat/]),
    item: findIdx([/item/, /desc/, /particular/, /work/]),
    location: findIdx([/loc/, /room/, /area/]),
    unit: findIdx([/^unit/, /uom/]),
    recQty: findIdx([/rec.*qty/, /^qty/, /quantity/]),
    recRate: findIdx([/rec.*rate/, /^rate\b/, /unit.*price/]),
    amount: findIdx([/rec.*amt/, /rec.*amount/, /^amount\b/, /^amt\b/]),
    iswQty: findIdx([/isw.*qty/]),
    iswRate: findIdx([/isw.*rate/]),
    tanQty: findIdx([/tan.*qty/, /cont.*qty/, /vendor.*qty/]),
    tanRate: findIdx([/tan.*rate/, /cont.*rate/, /vendor.*rate/]),
  };
}

function extractSheetMeta(rows, headerIdx) {
  const extracted = {};
  for (let i = 0; i < headerIdx; i++) {
    const k = String(rows[i]?.[0] ?? "").toLowerCase().replace(/[:.]/g, "").trim();
    const v = String(rows[i]?.[1] ?? "").trim();
    if (!k || !v) continue;
    if (k === "client") extracted.clientName = v;
    else if (k === "site") extracted.site = v;
    else if (k === "ref") extracted.ref = v;
    else if (k === "date") extracted.date = v;
  }
  return extracted;
}

export function auditWorkbookMath(buffer, { sheetLabel = "Sheet" } = {}) {
  const { sheetName, rows } = parseBoqWorkbook(buffer);
  const mistakes = [];
  if (!rows.length) {
    return { label: sheetLabel, sheetName, itemsCount: 0, itemsTotal: 0, printedTotal: null, mistakes: [{ row: 1, type: "empty", message: `Sheet "${sheetName}" is empty.` }] };
  }

  const hIdx = detectHeaderRow(rows);
  const cols = mapColumns(rows[hIdx]);
  let currentSec = "A";
  let secSum = 0;
  let itemsSum = 0;
  let itemsCount = 0;
  let printedTotal = null;

  for (let r = hIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => String(c).trim() === "")) continue;

    const excelRow = r + 1;
    const rawSr = String(row[cols.sr >= 0 ? cols.sr : 0] ?? "").trim();
    const rawItem = String(row[cols.item >= 0 ? cols.item : 1] ?? "").trim();
    const rawUnit = cols.unit >= 0 ? String(row[cols.unit] ?? "").trim() : "";
    const hasQty = cols.recQty >= 0 && hasValue(row[cols.recQty]);
    const hasRate = cols.recRate >= 0 && hasValue(row[cols.recRate]);
    const hasAmt = cols.amount >= 0 && hasValue(row[cols.amount]);

    if (/^(summary\s+of\s+estimate|notes)\b/i.test(rawItem) || /^(summary\s+of\s+estimate|notes)\b/i.test(rawSr)) {
      // Still scan remaining rows for the printed Grand Total row
      for (let rr = r + 1; rr < rows.length; rr++) {
        const label = (rows[rr] || []).map((c) => String(c || "")).join(" ");
        if (/\b(total\s*\(excluding\s*gst\)|total\s+project\s+cost|grand\s+total)\b/i.test(label)) {
          const nums = (rows[rr] || []).map((c) => toNum(c)).filter((n) => n > 0);
          if (nums.length) {
            printedTotal = nums[nums.length - 1];
            if (Math.abs(itemsSum - printedTotal) > 1) {
              mistakes.push({
                row: rr + 1,
                type: "grand_total",
                message: `Row ${rr + 1} (Summary Total): items sum to ₹${Math.round(itemsSum).toLocaleString("en-IN")}, but Excel total cell says ₹${Math.round(printedTotal).toLocaleString("en-IN")} (diff ₹${Math.round(itemsSum - printedTotal).toLocaleString("en-IN")}).`,
              });
            }
          }
          break;
        }
      }
      break;
    }

    if (/^sub[\s-]*total\b/i.test(rawItem)) {
      const sheetSub = cols.amount >= 0 ? toNum(row[cols.amount]) : 0;
      if (sheetSub > 0 && Math.abs(secSum - sheetSub) > 1) {
        mistakes.push({
          row: excelRow,
          type: "subtotal",
          message: `Row ${excelRow} (${rawItem}): Section ${currentSec} items sum to ₹${Math.round(secSum).toLocaleString("en-IN")}, but Excel sub-total says ₹${Math.round(sheetSub).toLocaleString("en-IN")} (diff ₹${Math.round(secSum - sheetSub).toLocaleString("en-IN")}).`,
        });
      }
      continue;
    }

    if (/\b(total\s*\(excluding\s*gst\)|total\s+project\s+cost|grand\s+total)\b/i.test(rawItem)) {
      const nums = row.map((c) => toNum(c)).filter((n) => n > 0);
      if (nums.length) {
        printedTotal = nums[nums.length - 1];
        if (Math.abs(itemsSum - printedTotal) > 1) {
          mistakes.push({
            row: excelRow,
            type: "grand_total",
            message: `Row ${excelRow} (${rawItem}): items sum to ₹${Math.round(itemsSum).toLocaleString("en-IN")}, but Excel total says ₹${Math.round(printedTotal).toLocaleString("en-IN")} (diff ₹${Math.round(itemsSum - printedTotal).toLocaleString("en-IN")}).`,
          });
        }
      }
      continue;
    }

    if (/^[A-Z]$/i.test(rawSr) && rawItem && !hasQty && !hasRate && !hasAmt && !rawUnit) {
      currentSec = rawSr.toUpperCase();
      secSum = 0;
      continue;
    }
    if (!rawSr && !rawUnit && !hasQty && !hasRate && !hasAmt) continue;
    if (!rawItem) continue;

    const amt = cols.amount >= 0 ? toNum(row[cols.amount]) : 0;
    let qty = hasQty ? toNum(row[cols.recQty]) : 0;
    let rate = hasRate ? toNum(row[cols.recRate]) : 0;
    if (!hasQty && amt > 0 && rate > 0 && Math.abs(amt - rate) > 0.01) {
      qty = Math.round((amt / rate) * 100) / 100;
      mistakes.push({
        row: excelRow,
        type: "missing_qty",
        message: `Row ${excelRow} ("${rawItem.split(/\r?\n/)[0].slice(0, 35)}"): Qty cell is blank (Unit cell had "${rawUnit}"); inferred Qty = ${qty} from ₹${amt} ÷ ₹${rate}.`,
      });
    } else if (!hasQty && (rate > 0 || amt > 0)) {
      qty = 1;
    }
    if (rate === 0 && amt > 0 && qty > 0) rate = Math.round((amt / qty) * 100) / 100;

    const calcAmt = Math.round(qty * rate * 100) / 100;
    const shortName = rawItem.split(/\r?\n/)[0].slice(0, 35);
    if (!hasQty && amt > 0 && rate > 0 && Math.abs(amt - rate) > 0.01) {
      // already recorded missing_qty above; attach editable values to last mistake
      const last = mistakes[mistakes.length - 1];
      if (last && last.row === excelRow) {
        last.qty = qty;
        last.rate = rate;
        last.amt = amt;
        last.item = shortName;
      }
    }
    if (hasAmt && Math.abs(calcAmt - amt) > 1) {
      mistakes.push({
        row: excelRow,
        type: "row_math",
        item: shortName,
        qty,
        rate,
        amt,
        message: `Row ${excelRow} ("${shortName}"): Qty (${qty}) × Rate (₹${rate}) = ₹${Math.round(calcAmt).toLocaleString("en-IN")}, but Excel Amount says ₹${Math.round(amt).toLocaleString("en-IN")}.`,
      });
    } else if (qty > 0 && rate === 0 && amt === 0) {
      mistakes.push({
        row: excelRow,
        type: "zero_rate",
        item: shortName,
        qty,
        rate,
        amt,
        message: `Row ${excelRow} ("${shortName}"): Qty ${qty} has ₹0 Rate & Amount.`,
      });
    }

    const lineAmt = hasAmt ? amt : calcAmt;
    secSum += lineAmt;
    itemsSum += lineAmt;
    itemsCount++;
  }

  return { label: sheetLabel, sheetName, itemsCount, itemsTotal: Math.round(itemsSum), printedTotal, mistakes };
}

export async function enhanceBoqAndContent({ workbookBuffer, vendorWorkbooks = [], meta = {}, imageDescriptions = [] }) {
  const issues = [];
  const sections = {};
  const lines = [];
  let sheetMeta = {};

  if (workbookBuffer) {
    const { sheetName, rows } = parseBoqWorkbook(workbookBuffer);
    if (!rows.length) {
      issues.push({ level: "error", field: "excel", message: `Sheet "${sheetName}" is empty.` });
    } else {
      const hIdx = detectHeaderRow(rows);
      sheetMeta = extractSheetMeta(rows, hIdx);
      const cols = mapColumns(rows[hIdx]);
      if (cols.item < 0) {
        issues.push({
          level: "warn",
          field: "excel",
          message: "Could not detect an Item/Description column header; using column 2 as fallback.",
        });
      }

      let currentSecCode = "A";
      let nextSecChar = 65;

      for (let r = hIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row || row.every((c) => String(c).trim() === "")) continue;

        const srCol = cols.sr >= 0 ? cols.sr : 0;
        const rawSr = String(row[srCol] ?? "").trim();
        const rawItem = String(row[cols.item >= 0 ? cols.item : 1] ?? "").trim();
        const rawSec = cols.section >= 0 ? String(row[cols.section] ?? "").trim() : "";
        const rawLoc = cols.location >= 0 ? String(row[cols.location] ?? "").trim() : "";
        const rawUnit = cols.unit >= 0 ? String(row[cols.unit] ?? "").trim() : "";

        const hasQty = cols.recQty >= 0 && hasValue(row[cols.recQty]);
        const hasRate = cols.recRate >= 0 && hasValue(row[cols.recRate]);
        const hasAmt = cols.amount >= 0 && hasValue(row[cols.amount]);

        // Skip sub-total / total / summary rows; stop at Summary of Estimate / Notes
        if (/^(summary\s+of\s+estimate|notes)\b/i.test(rawItem) || /^(summary\s+of\s+estimate|notes)\b/i.test(rawSr)) {
          break;
        }
        if (/^sub[\s-]*total\b/i.test(rawItem)) {
          const sheetSub = cols.amount >= 0 ? toNum(row[cols.amount]) : 0;
          const calcSub = lines
            .filter((l) => l[0] === currentSecCode)
            .reduce((s, l) => s + l[6] * l[7], 0);
          if (sheetSub > 0 && Math.abs(calcSub - sheetSub) > 1) {
            issues.push({
              level: "warn",
              field: `Section ${currentSecCode}`,
              message: `Excel sub-total mismatch: items sum to ₹${Math.round(calcSub).toLocaleString("en-IN")}, sheet sub-total says ₹${Math.round(sheetSub).toLocaleString("en-IN")} (diff ₹${Math.round(calcSub - sheetSub).toLocaleString("en-IN")}).`,
            });
          }
          continue;
        }
        if (/^(total|grand\s+total)\b/i.test(rawItem)) continue;

        // Case 1: Section header row like ["A", "Demolition", "", "", "", "", ""]
        if (/^[A-Z]$/i.test(rawSr) && rawItem && !hasQty && !hasRate && !hasAmt && !rawUnit) {
          currentSecCode = rawSr.toUpperCase();
          sections[currentSecCode] = cleanText(rawItem, { capitalizeFirst: true });
          continue;
        }

        // Case 2: Section header row in dedicated Section column with empty item
        if (!rawItem && rawSec) {
          const code = rawSec.slice(0, 1).toUpperCase();
          currentSecCode = /^[A-Z]$/.test(code) ? code : String.fromCharCode(nextSecChar++);
          sections[currentSecCode] =
            cleanText(rawSec.replace(/^[A-Z][.:)\s-]+/, ""), { capitalizeFirst: true }) || `Section ${currentSecCode}`;
          continue;
        }

        // Case 3: Inline section title like "A. Demolition" with no qty/rate/amount
        if (!rawSr && /^[A-Z][.:)\s-]+\S/.test(rawItem) && !hasQty && !hasRate && !hasAmt) {
          currentSecCode = rawItem[0].toUpperCase();
          sections[currentSecCode] = cleanText(rawItem.replace(/^[A-Z][.:)\s-]+/, ""), { capitalizeFirst: true });
          continue;
        }

        // Case 4: Narrative/intro paragraph row with no Sr., no Unit, no Qty, no Rate, no Amount
        if (!rawSr && !rawUnit && !hasQty && !hasRate && !hasAmt) continue;

        if (!rawItem) continue;

        if (rawSec) {
          const secMatch = rawSec.match(/^([A-Z])\b/i);
          if (secMatch) {
            currentSecCode = secMatch[1].toUpperCase();
            if (!sections[currentSecCode]) {
              const label = rawSec.replace(/^[A-Z][.:)\s-]+/, "").trim();
              sections[currentSecCode] = cleanText(label, { capitalizeFirst: true }) || `Section ${currentSecCode}`;
            }
          }
        } else if (!sections[currentSecCode]) {
          sections[currentSecCode] = "General works";
        }

        const fixedItem = cleanText(rawItem, { capitalizeFirst: true });
        if (fixedItem !== rawItem) {
          issues.push({
            level: "fixed",
            field: `Row ${r + 1}`,
            message: `Grammar/format cleaned: "${rawItem.slice(0, 45)}..."`,
          });
        }

        const fixedLoc = cleanText(rawLoc || "General", { capitalizeFirst: true });
        const fixedUnit = normalizeUnit(rawUnit);
        if (rawUnit && fixedUnit !== rawUnit) {
          issues.push({
            level: "fixed",
            field: `Row ${r + 1}`,
            message: `Normalized unit "${rawUnit}" → "${fixedUnit}"`,
          });
        }

        const amt = cols.amount >= 0 ? toNum(row[cols.amount]) : 0;
        let recQty = hasQty ? toNum(row[cols.recQty]) : 0;
        let recRate = hasRate ? toNum(row[cols.recRate]) : 0;

        // If Qty is blank but Amount & Rate are both present (e.g. Qty accidentally put in Unit column), infer Qty = Amount / Rate
        if (!hasQty && amt > 0 && recRate > 0 && Math.abs(amt - recRate) > 0.01) {
          recQty = Math.round((amt / recRate) * 100) / 100;
          issues.push({
            level: "fixed",
            field: `Row ${r + 1}`,
            message: `Inferred Qty = ${recQty} from Amount (₹${amt}) ÷ Rate (₹${recRate}) for "${fixedItem.slice(0, 40)}"`,
          });
        } else if (!hasQty && (recRate > 0 || amt > 0)) {
          // Lump-sum / fixed-price rows: e.g. Unit="LS", Qty="", Rate=12500, Amount=12500
          recQty = 1;
        }
        if (recRate === 0 && amt > 0 && recQty > 0) {
          recRate = Math.round((amt / recQty) * 100) / 100;
        }

        const iswQty = cols.iswQty >= 0 && hasValue(row[cols.iswQty]) ? toNum(row[cols.iswQty]) : recQty;
        const iswRate = cols.iswRate >= 0 && hasValue(row[cols.iswRate]) ? toNum(row[cols.iswRate]) : recRate;
        const tanQty = cols.tanQty >= 0 && hasValue(row[cols.tanQty]) ? toNum(row[cols.tanQty]) : 0;
        const tanRate =
          cols.tanRate >= 0 && hasValue(row[cols.tanRate]) ? toNum(row[cols.tanRate]) : 0;

        if (recQty > 0 && recRate === 0) {
          issues.push({
            level: "warn",
            field: `Row ${r + 1}`,
            message: `"${fixedItem.slice(0, 50)}" has quantity ${recQty} but rate is ₹0.`,
          });
        }

        lines.push([
          currentSecCode,
          fixedItem,
          fixedLoc,
          fixedUnit,
          recQty,
          recRate,
          iswQty,
          iswRate,
          tanQty,
          tanRate,
        ]);
      }
    }
  }

  let aiProvider = "built-in-rules";
  const cleanedImages = imageDescriptions.map((img, i) => {
    const caption = cleanText(img.description || `View ${i + 1}`, { capitalizeFirst: true });
    if (caption !== (img.description || "")) {
      issues.push({
        level: "fixed",
        field: `Image ${i + 1}`,
        message: `Cleaned image description: "${caption}"`,
      });
    }
    return { ...img, description: caption };
  });

  const copilotEndpoint = process.env.COPILOT_ENDPOINT || process.env.AZURE_OPENAI_ENDPOINT;
  const copilotKey = process.env.COPILOT_API_KEY || process.env.AZURE_OPENAI_API_KEY;
  const copilotBearer = process.env.M365_COPILOT_TOKEN || process.env.COPILOT_BEARER_TOKEN;

  const applyAiPatches = (patches, label) => {
    patches.forEach((p) => {
      if (lines[p.i]) {
        if (p.item && p.item !== lines[p.i][1]) {
          issues.push({ level: "fixed", field: `${label} Row ${p.i + 1}`, message: `Grammar/format: "${lines[p.i][1]}" → "${p.item}"` });
          lines[p.i][1] = p.item;
        }
        if (p.location && p.location !== lines[p.i][2]) {
          lines[p.i][2] = p.location;
        }
      }
    });
  };

  if ((copilotEndpoint && (copilotKey || copilotBearer)) && lines.length > 0 && lines.length <= 150) {
    try {
      const deployment = process.env.COPILOT_DEPLOYMENT || "gpt-4o";
      const apiVer = process.env.COPILOT_API_VERSION || "2024-08-01-preview";
      const base = copilotEndpoint.replace(/\/$/, "");
      const url = base.includes("/chat/completions")
        ? base
        : `${base}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVer)}`;
      const headers = { "Content-Type": "application/json" };
      if (copilotKey) headers["api-key"] = copilotKey;
      if (copilotBearer) headers["Authorization"] = `Bearer ${copilotBearer}`;

      const payload = JSON.stringify(lines.slice(0, 80).map((l, i) => ({ i, item: l[1], location: l[2] })));
      const resp = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          temperature: 0.1,
          messages: [
            {
              role: "system",
              content:
                'You are Microsoft Copilot for Ina SpaceWorks interior design BOQ & proposal formatting. Fix spelling, grammar, and punctuation errors in item descriptions and locations without changing numbers or technical intent. Return ONLY a strict JSON array of changed rows: [{"i":index,"item":"...","location":"..."}].',
            },
            { role: "user", content: payload },
          ],
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        const text = json.choices?.[0]?.message?.content || "";
        const match = text.match(/\[[\s\S]*\]/);
        if (match) {
          applyAiPatches(JSON.parse(match[0]), "Copilot");
          aiProvider = "microsoft-copilot";
        }
      } else {
        issues.push({ level: "warn", field: "Copilot", message: `Copilot returned HTTP ${resp.status}; used built-in enhancer.` });
      }
    } catch (e) {
      issues.push({ level: "warn", field: "Copilot", message: `Microsoft Copilot skipped (${e.message}); used built-in enhancer.` });
    }
  } else if (process.env.GEMINI_API_KEY && lines.length > 0 && lines.length <= 120) {
    const prompt =
      `Fix any spelling/grammar errors in these interior design BOQ item names and locations. Return strict JSON array of objects [{"i":index,"item":"...","location":"..."}]. Only include rows that need changes.\n` +
      JSON.stringify(lines.slice(0, 120).map((l, i) => ({ i, item: l[1], location: l[2] })));
    const geminiModels = ["gemini-flash-latest", "gemini-3.5-flash", "gemini-3-flash-preview", "gemini-flash-lite-latest"];
    for (const gm of geminiModels) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent?key=${process.env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1 } }),
          }
        );
        if (resp.ok) {
          const json = await resp.json();
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
          const match = text.match(/\[[\s\S]*\]/);
          if (match) {
            applyAiPatches(JSON.parse(match[0]), "AI");
          }
          aiProvider = gm;
          break;
        }
      } catch {
        // try next model
      }
    }
    if (aiProvider === "built-in-rules") {
      issues.push({ level: "warn", field: "AI", message: "Gemini models unavailable right now; used built-in grammar enhancer." });
    }
  }

  const totalRecommended = lines.reduce((sum, l) => sum + l[6] * l[7], 0);
  const longestItem = lines.reduce((m, l) => Math.max(m, String(l[1]).length), 0);
  const recommendedPageSize = longestItem > 85 || lines.length > 90 ? "A3" : "A4";

  // Parse optional vendor comparison workbooks and align with primary lines
  const shortTitle = (s) => String(s || "").split("—")[0].trim().toLowerCase();
  const vendors = [];
  for (const vw of vendorWorkbooks) {
    if (!vw?.buffer) continue;
    const vParsed = await enhanceBoqAndContent({ workbookBuffer: vw.buffer, vendorWorkbooks: [], meta: {}, imageDescriptions: [] });
    const findMatch = (l, idx) =>
      vParsed.lines.find((vl) => vl[0] === l[0] && vl[1].toLowerCase() === l[1].toLowerCase() && vl[2].toLowerCase() === l[2].toLowerCase()) ||
      vParsed.lines.find((vl) => vl[0] === l[0] && shortTitle(vl[1]) === shortTitle(l[1]) && vl[2].toLowerCase() === l[2].toLowerCase()) ||
      vParsed.lines.find((vl) => vl[1].toLowerCase() === l[1].toLowerCase()) ||
      vParsed.lines[idx];
    const amounts = lines.map((l, idx) => {
      const match = findMatch(l, idx);
      return match ? Math.round(match[6] * match[7]) : 0;
    });
    const rates = lines.map((l, idx) => {
      const match = findMatch(l, idx);
      return match ? [match[6], match[7]] : [0, 0];
    });
    vendors.push({
      name: cleanText(vw.name || "Vendor", { capitalizeFirst: true }),
      amounts,
      rates,
      total: amounts.reduce((a, b) => a + b, 0),
    });
  }

  return {
    aiProvider,
    sections,
    lines,
    vendors,
    cleanedImages,
    totalRecommended,
    recommendedPageSize,
    preferredPageSize: "A4",
    issues,
    meta: {
      clientName: cleanText(meta.clientName || sheetMeta.clientName || "Valued Client", { capitalizeFirst: true }),
      projectTitle: cleanText(meta.projectTitle || "Interior Proposal", { capitalizeFirst: true }),
      site: cleanText(meta.site || sheetMeta.site || "Mumbai / Thane", { capitalizeFirst: true }),
      ref: sheetMeta.ref || "",
    },
  };
}
