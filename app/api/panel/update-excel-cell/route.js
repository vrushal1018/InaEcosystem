import fs from "fs/promises";
import path from "path";
import * as XLSX from "xlsx";
import { getClientIp, getCurrentSession } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import { getProposalAsync, saveProposalAsync } from "@/lib/proposals";
import { auditWorkbookMath, enhanceBoqAndContent, parseBoqWorkbook } from "@/lib/enhancer";
import { getWritableDataDir } from "@/lib/storage";
import { sbDownloadFile, sbUploadFile } from "@/lib/supabase";

export const runtime = "nodejs";

function findColIndices(rows) {
  let hIdx = 0;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const joined = (rows[i] || []).map((c) => String(c).toLowerCase()).join(" ");
    if (
      (joined.includes("item") || joined.includes("description") || joined.includes("particular")) &&
      (joined.includes("qty") || joined.includes("rate") || joined.includes("unit"))
    ) {
      hIdx = i;
      break;
    }
  }
  const hdr = rows[hIdx] || [];
  const findIdx = (patterns) =>
    hdr.findIndex((cell) => patterns.some((rx) => rx.test(String(cell).toLowerCase().trim())));
  return {
    qtyCol: findIdx([/rec.*qty/, /^qty/, /quantity/]),
    rateCol: findIdx([/rec.*rate/, /^rate\b/, /unit.*price/]),
    amtCol: findIdx([/rec.*amt/, /rec.*amount/, /^amount\b/, /^amt\b/]),
  };
}

export async function POST(req) {
  const session = getCurrentSession();
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const slug = String(body?.slug || "").trim();
  const filename = path.basename(String(body?.filename || ""));
  const excelRow = Number(body?.excelRow || 0);
  if (!slug || !filename || excelRow < 1) {
    return Response.json({ error: "slug, filename, and valid excelRow are required" }, { status: 400 });
  }

  const data = await getProposalAsync(slug);
  if (!data?.sourceFiles?.batchId) {
    return Response.json({ error: "Proposal has no attached source Excel batch" }, { status: 404 });
  }

  const safeBatch = String(data.sourceFiles.batchId).replace(/[^a-zA-Z0-9_-]/g, "");
  const uploadDir = getWritableDataDir("uploads", safeBatch);
  const targetPath = path.join(uploadDir, filename);

  let buf = null;
  try {
    buf = await fs.readFile(targetPath);
  } catch {
    buf = await sbDownloadFile(`uploads/${safeBatch}/${filename}`);
  }
  if (!buf) {
    return Response.json({ error: `Excel file not found: ${filename}` }, { status: 404 });
  }

  const wb = XLSX.read(buf, { type: "buffer" });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const { rows } = parseBoqWorkbook(buf);
  const { qtyCol, rateCol, amtCol } = findColIndices(rows);

  const setCellNum = (colIdx, val) => {
    if (colIdx < 0 || val == null || val === "") return;
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    const addr = XLSX.utils.encode_cell({ r: excelRow - 1, c: colIdx });
    ws[addr] = { t: "n", v: num };
  };

  setCellNum(qtyCol, body.qty);
  setCellNum(rateCol, body.rate);
  setCellNum(amtCol, body.amt);

  const updatedBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  await fs.writeFile(targetPath, updatedBuf);
  await sbUploadFile(`uploads/${safeBatch}/${filename}`, updatedBuf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

  // Re-parse Primary + Vendor sheets so the proposal output updates automatically
  let primaryBuf = null;
  try {
    primaryBuf = await fs.readFile(path.join(uploadDir, path.basename(data.sourceFiles.primaryExcel)));
  } catch {
    primaryBuf = await sbDownloadFile(`uploads/${safeBatch}/${path.basename(data.sourceFiles.primaryExcel)}`);
  }
  const vendorWorkbooks = [];
  for (const v of data.sourceFiles.vendorExcels || []) {
    try {
      const vb = await fs.readFile(path.join(uploadDir, path.basename(v.filename)));
      vendorWorkbooks.push({ name: v.name, filename: v.filename, buffer: vb });
    } catch {
      const sbVb = await sbDownloadFile(`uploads/${safeBatch}/${path.basename(v.filename)}`);
      if (sbVb) vendorWorkbooks.push({ name: v.name, filename: v.filename, buffer: sbVb });
    }
  }

  const parsed = await enhanceBoqAndContent({ workbookBuffer: primaryBuf, vendorWorkbooks });
  const hasFeeSection = Object.values(parsed.sections).some((s) => /professional\s*fee|consultancy/i.test(String(s)));

  const updatedProposal = {
    ...data,
    sections: parsed.sections,
    lines: parsed.lines,
    vendors: parsed.vendors,
    money: {
      ...data.money,
      contractValue: parsed.totalRecommended,
      fee: hasFeeSection ? 0 : data.money?.fee || 0,
    },
    enhancedHash: null, // invalidate AI cache because sheet changed
    lastEnhancedAt: new Date().toISOString(),
  };

  await saveProposalAsync(updatedProposal);

  // Re-run individual sheet audits
  const sheetAudits = [];
  const primaryAudit = auditWorkbookMath(primaryBuf, { sheetLabel: data.primaryLabel || "Primary Sheet" });
  primaryAudit.filename = data.sourceFiles.primaryExcel;
  sheetAudits.push(primaryAudit);

  for (const vw of vendorWorkbooks) {
    const vAudit = auditWorkbookMath(vw.buffer, { sheetLabel: vw.name });
    vAudit.filename = vw.filename;
    sheetAudits.push(vAudit);
  }

  appendAuditLog({
    actor: session.uniqueId,
    action: "EXCEL_CELL_UPDATED",
    detail: `Updated ${filename} Row ${excelRow} (qty=${body.qty}, rate=${body.rate}, amt=${body.amt}) -> /p/${slug}`,
    ip: getClientIp(req),
  });

  return Response.json({
    ok: true,
    calcReport: {
      outputTotalAfter: parsed.totalRecommended,
      sheetTotal: parsed.totalRecommended,
      sheetAudits,
      fixed: [`Saved ${filename} Row ${excelRow} and updated proposal output.`],
      warnings: [],
    },
  });
}
