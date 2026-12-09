// Builds the 2-sheet Rework Comparison PDF on ISW letterhead (client side). Returns a Blob.
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { favoredSource } from "@/lib/quote";

const toDataURL = async (u) => {
  const b = await (await fetch(u)).blob();
  return await new Promise((r) => {
    const f = new FileReader();
    f.onload = () => r(f.result);
    f.readAsDataURL(b);
  });
};
const toB64 = async (u) => (await toDataURL(u)).split(",")[1];

export async function makeReworkComparisonPDF({ data, m, st, c, note = "" }) {
  const fmt = (n) => Math.round(n).toLocaleString("en-IN");
  const r = (n) => "₹ " + fmt(n);
  const diffFmt = (d) => (d === 0 ? "0" : (d > 0 ? "+" : "-") + fmt(Math.abs(d)));

  const [bg, reg, bold, light] = await Promise.all([
    toDataURL("/img/letterhead.jpg"),
    toB64("/fonts/Poppins-Regular.ttf"),
    toB64("/fonts/Poppins-Bold.ttf"),
    toB64("/fonts/Poppins-Light.ttf"),
  ]);

  const pageW = 210;
  const pageH = 297;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  [
    ["Regular", reg, "normal"],
    ["Bold", bold, "bold"],
    ["Light", light, "light"],
  ].forEach(([k, b64, s]) => {
    doc.addFileToVFS(`P-${k}.ttf`, b64);
    doc.addFont(`P-${k}.ttf`, "Poppins", s);
  });

  const BLUE = [36, 149, 211];
  const INK = [17, 17, 17];
  const MUT = [107, 107, 107];
  const RED_BG = [254, 226, 226]; // Light red highlight for client changes
  const RED_TX = [153, 27, 27];
  const X = 20;
  const W = pageW - 40;
  const TOP = 42;
  const BOT = pageH - 42;
  const painted = new Set();

  const paint = () => {
    const p = doc.getCurrentPageInfo().pageNumber;
    if (painted.has(p)) return;
    painted.add(p);
    doc.addImage(bg, "JPEG", 0, 0, pageW, pageH, "lh", "FAST");
  };
  paint();

  let y = TOP;
  const room = (h) => {
    if (y + h > BOT) {
      doc.addPage();
      paint();
      y = TOP;
    }
  };
  const head = (s) => {
    y += 3;
    room(14);
    doc.setFont("Poppins", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...INK);
    doc.text(s, X, y);
    doc.setDrawColor(...BLUE);
    doc.setLineWidth(0.6);
    doc.line(X, y + 2, X + 14, y + 2);
    y += 7;
  };
  const tbl = (h, body, opt = {}) => {
    autoTable(
      doc,
      Object.assign(
        {
          head: [h],
          body,
          startY: y,
          margin: { left: X, right: 20, top: TOP, bottom: pageH - BOT },
          theme: "grid",
          styles: {
            font: "Poppins",
            fontStyle: "normal",
            fontSize: 7.8,
            cellPadding: 1.6,
            textColor: INK,
            lineColor: [214, 210, 203],
            lineWidth: 0.2,
          },
          headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold" },
          willDrawPage: () => paint(),
        },
        opt
      )
    );
    y = doc.lastAutoTable.finalY + 6;
  };

  const S = m.SECS || {};
  const keys = Object.keys(S);
  const vendors = m.VENDORS || [];
  const primaryLabel = data.primaryLabel || "ISW estimate";
  const netDiff = Math.round(c.w - m.ISWT);

  doc.setFont("Poppins", "light");
  doc.setFontSize(20);
  doc.setTextColor(...INK);
  doc.text("Rework Request · Comparison Sheets", X, y);
  y += 7;

  doc.setFont("Poppins", "bold");
  doc.setFontSize(13);
  doc.text(data.project?.title?.replace(/\.$/, "") || data.slug, X, y);
  y += 7;

  [
    ["Client", data.client?.name || "—"],
    ["Proposal", `${data.ref} Rev ${data.rev}, dated ${data.date}`],
    ["Requested on", new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })],
    ["Client note", note || "(No textual note)"],
  ].forEach(([k, v]) => {
    room(5);
    doc.setFont("Poppins", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...MUT);
    doc.text(k, X, y);
    doc.setTextColor(...INK);
    const l = doc.splitTextToSize(String(v), W - 28);
    doc.text(l, X + 28, y);
    y += l.length * 4 + 0.8;
  });
  y += 3;

  tbl(
    ["Overall Comparison", "Amount"],
    [
      [`Sheet 1 · Original ${primaryLabel} (all items)`, r(m.ISWT)],
      [
        "Sheet 2 · Client Revised Total",
        netDiff !== 0 ? { content: r(c.w), styles: { fillColor: RED_BG, textColor: RED_TX, fontStyle: "bold" } } : r(c.w),
      ],
      [
        "Net Difference (Client - Original)",
        netDiff !== 0
          ? { content: `${netDiff > 0 ? "+" : "-"} ₹ ${fmt(Math.abs(netDiff))}`, styles: { fillColor: RED_BG, textColor: RED_TX, fontStyle: "bold" } }
          : "₹ 0",
      ],
    ],
    { columnStyles: { 1: { halign: "right", cellWidth: 46 } } }
  );

  // SHEET 1: ORIGINAL ISW SHEET
  head("Sheet 1: Original Ina SpaceWorks Sheet (Our Sheet)");
  const s1SecHead = ["Section", primaryLabel, ...vendors.map((v) => v.name)];
  const s1SecBody = keys
    .map((k) => {
      const si = m.L.reduce((acc, x, i) => (x[0] === k ? acc + m.ISW[i] : acc), 0);
      return [
        `${k}. ${S[k]}`,
        fmt(si),
        ...vendors.map((v) => fmt(m.L.reduce((acc, x, i) => (x[0] === k ? acc + (v.amounts[i] || 0) : acc), 0))),
      ];
    })
    .concat([[{ content: "Total", styles: { fontStyle: "bold" } }, { content: fmt(m.ISWT), styles: { fontStyle: "bold" } }, ...vendors.map((v) => fmt(v.total))]]);
  const s1SecColStyles = {};
  for (let ci = 1; ci < s1SecHead.length; ci++) s1SecColStyles[ci] = { halign: "right" };
  tbl(s1SecHead, s1SecBody, { columnStyles: s1SecColStyles });

  let n1 = 0;
  const s1Body = [];
  const s1Span = 4 + vendors.length;
  keys.forEach((k) => {
    s1Body.push([{ content: `${k}. ${S[k]}`, colSpan: s1Span, styles: { fillColor: [236, 233, 227], fontStyle: "bold" } }]);
    m.L.forEach((x, i) => {
      if (x[0] !== k) return;
      s1Body.push([
        String(++n1),
        x[1],
        x[2],
        fmt(m.ISW[i]),
        ...vendors.map((v) => fmt(v.amounts[i] || 0)),
      ]);
    });
  });
  const s1ColStyles = { 0: { cellWidth: 8 }, 2: { cellWidth: 22 } };
  for (let ci = 3; ci < s1Span; ci++) s1ColStyles[ci] = { halign: "right" };
  tbl(["#", "Item", "Location", primaryLabel, ...vendors.map((v) => v.name)], s1Body, { columnStyles: s1ColStyles });

  // SHEET 2: CLIENT REVISED SHEET (HIGHLIGHTED IN LIGHT RED)
  doc.addPage();
  paint();
  y = TOP;
  head("Sheet 2: Client Revised Sheet (Changed Columns in Light Red)");

  const redCell = (val) => ({ content: String(val), styles: { fillColor: RED_BG, textColor: RED_TX, fontStyle: "bold" } });

  const s2SecBody = keys
    .map((k) => {
      const ids = m.L.map((_, i) => i).filter((i) => m.L[i][0] === k);
      const origSec = ids.reduce((acc, i) => acc + m.ISW[i], 0);
      const revSec = st.sp[k] != null ? st.sp[k] : ids.reduce((acc, i) => acc + c.eff(i), 0);
      const secDiff = Math.round(revSec - origSec);
      const secChanged = st.sp[k] != null || secDiff !== 0 || ids.some((i) => !st.inc[i] || st.price[i] != null || (st.pick && st.pick[i]));
      return [
        `${k}. ${S[k]}`,
        fmt(origSec),
        secChanged ? redCell(fmt(revSec)) : fmt(revSec),
        secChanged ? redCell(diffFmt(secDiff)) : diffFmt(secDiff),
      ];
    })
    .concat([
      [
        { content: "Total", styles: { fontStyle: "bold" } },
        { content: fmt(m.ISWT), styles: { fontStyle: "bold" } },
        netDiff !== 0 ? redCell(fmt(c.w)) : { content: fmt(c.w), styles: { fontStyle: "bold" } },
        netDiff !== 0 ? redCell(diffFmt(netDiff)) : "0",
      ],
    ]);

  tbl(["Section", `Original ${primaryLabel}`, "Client Revised", "Difference"], s2SecBody, {
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } },
  });

  let n2 = 0;
  const s2Body = [];
  const s2Span = 8;
  keys.forEach((k) => {
    const secOverride = st.sp[k] != null;
    s2Body.push([
      {
        content: `${k}. ${S[k]}` + (secOverride ? `  (CLIENT SECTION OVERRIDE: ₹ ${fmt(st.sp[k])})` : ""),
        colSpan: s2Span,
        styles: { fillColor: secOverride ? RED_BG : [236, 233, 227], textColor: secOverride ? RED_TX : INK, fontStyle: "bold" },
      },
    ]);
    m.L.forEach((x, i) => {
      if (x[0] !== k) return;
      const orig = m.ISW[i];
      const inc = !!st.inc[i];
      const fav = favoredSource(data, m, st, i);
      const clientFinal = inc ? (secOverride ? orig : c.eff(i)) : 0;
      const diff = Math.round(clientFinal - orig);
      const hasCustomPrice = st.price[i] != null;
      const hasVendorPick = st.pick && st.pick[i] && st.pick[i] !== "isw";
      const dropped = !inc;
      const changed = hasCustomPrice || hasVendorPick || dropped || secOverride || diff !== 0;

      s2Body.push([
        String(++n2),
        x[1],
        x[2],
        dropped ? redCell("No") : "Yes",
        fmt(orig),
        hasCustomPrice ? redCell(fmt(st.price[i])) : secOverride ? redCell("Section") : "",
        hasVendorPick || hasCustomPrice || secOverride ? redCell(fav.label) : fav.label,
        changed ? redCell(fmt(clientFinal)) : fmt(clientFinal),
        diff !== 0 ? redCell(diffFmt(diff)) : diffFmt(diff),
      ]);
    });
  });

  // Note: 9 columns in Sheet 2 item table
  tbl(
    ["#", "Item", "Location", "Incl.", primaryLabel, "Your Price", "Chosen", "Client Final", "Diff"],
    s2Body.map((row) => (row.length === 1 ? [{ ...row[0], colSpan: 9 }] : row)),
    {
      styles: { font: "Poppins", fontSize: 7.2, cellPadding: 1.4, textColor: INK, lineColor: [214, 210, 203], lineWidth: 0.2 },
      headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold" },
      columnStyles: {
        0: { cellWidth: 7 },
        2: { cellWidth: 19 },
        3: { cellWidth: 10, halign: "center" },
        4: { halign: "right", cellWidth: 16 },
        5: { halign: "right", cellWidth: 16 },
        6: { cellWidth: 18 },
        7: { halign: "right", cellWidth: 17 },
        8: { halign: "right", cellWidth: 15 },
      },
    }
  );

  const pc = doc.getNumberOfPages();
  for (let p = 1; p <= pc; p++) {
    doc.setPage(p);
    doc.setFont("Poppins", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUT);
    doc.text(`${data.ref} R${data.rev} · Rework Comparison · Page ${p} of ${pc}`, pageW - 20, 22, { align: "right" });
  }

  return doc.output("blob");
}
