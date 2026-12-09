// Builds the accepted copy on the ISW letterhead (client side). Returns a Blob.
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { favoredSource } from "@/lib/quote";

const toDataURL = async (u) => {
  const b = await (await fetch(u)).blob();
  return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
};
const toB64 = async (u) => (await toDataURL(u)).split(",")[1];

export async function makeAcceptedPDF({ data, m, st, c, acc }) {
  const fmt = (n) => Math.round(n).toLocaleString("en-IN");
  const r = (n) => "₹ " + fmt(n);
  const [bg, reg, bold, light] = await Promise.all([
    toDataURL("/img/letterhead.jpg"), toB64("/fonts/Poppins-Regular.ttf"), toB64("/fonts/Poppins-Bold.ttf"), toB64("/fonts/Poppins-Light.ttf"),
  ]);
  const isA3 = (acc?.pageSize || data.pageSizePreference || "A4").toUpperCase() === "A3";
  const pageW = isA3 ? 297 : 210, pageH = isA3 ? 420 : 297;
  const doc = new jsPDF({ unit: "mm", format: isA3 ? "a3" : "a4" });
  [["Regular", reg, "normal"], ["Bold", bold, "bold"], ["Light", light, "light"]].forEach(([k, b64, s]) => {
    doc.addFileToVFS(`P-${k}.ttf`, b64); doc.addFont(`P-${k}.ttf`, "Poppins", s);
  });
  const BLUE = [36, 149, 211], INK = [17, 17, 17], MUT = [107, 107, 107], X = 25, W = pageW - 50, TOP = 44, BOT = pageH - 45;
  const painted = new Set();
  const paint = () => { const p = doc.getCurrentPageInfo().pageNumber; if (painted.has(p)) return; painted.add(p); doc.addImage(bg, "JPEG", 0, 0, pageW, pageH, "lh", "FAST"); };
  paint();
  let y = TOP;
  const room = (h) => { if (y + h > BOT) { doc.addPage(); paint(); y = TOP; } };
  const txt = (s, o = {}) => {
    doc.setFont("Poppins", o.st || "normal"); doc.setFontSize(o.sz || 9.5); doc.setTextColor(...(o.c || INK));
    const lines = doc.splitTextToSize(String(s), o.w || W); room(lines.length * (o.lh || 4.4));
    doc.text(lines, o.x || X, y); y += lines.length * (o.lh || 4.4) + (o.after || 0);
  };
  const head = (s) => { y += 4; room(14); doc.setFont("Poppins", "bold"); doc.setFontSize(12.5); doc.setTextColor(...INK); doc.text(s, X, y); doc.setDrawColor(...BLUE); doc.setLineWidth(0.6); doc.line(X, y + 2, X + 12, y + 2); y += 8; };
  const tbl = (h, body, opt = {}) => {
    autoTable(doc, Object.assign({
      head: [h], body, startY: y, margin: { left: X, right: 25, top: TOP, bottom: pageH - BOT }, theme: "grid",
      styles: { font: "Poppins", fontStyle: "normal", fontSize: 8.2, cellPadding: 1.8, textColor: INK, lineColor: [214, 210, 203], lineWidth: 0.2 },
      headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold" }, willDrawPage: () => paint(),
    }, opt));
    y = doc.lastAutoTable.finalY + 6;
  };
  const S = m.SECS, CV = data.money.contractValue, FEE = data.money.fee;
  const vendors = m.VENDORS || [];
  const primaryLabel = data.primaryLabel || "ISW estimate";

  const isPreviewQ = Boolean(acc?.isQuotationPreview);
  doc.setFont("Poppins", "light"); doc.setFontSize(22); doc.setTextColor(...INK); doc.text(isPreviewQ ? "Quotation" : "Proposal acceptance", X, y); y += 9;
  doc.setFont("Poppins", "bold"); doc.setFontSize(15); doc.text(data.project.title.replace(/\.$/, ""), X, y); y += 8;
  (isPreviewQ
    ? [["Client", data.client.name], ["Site", acc?.address || data.project.site], ["Proposal", `${data.ref} Rev ${data.rev}, dated ${data.date}`], ["Our role", data.project.role], ["Contract value", `${r(CV)}, GST extra if applicable`]]
    : [["Client", data.client.name], ["Accepted by", acc.name], ["Site", acc.address], ["Mobile", acc.mobile], ["Email", acc.email],
       acc.pin ? ["Map pin", `${acc.pin.lat.toFixed(6)}, ${acc.pin.lng.toFixed(6)}`] : null,
       ["Proposal", `${data.ref} Rev ${data.rev}, dated ${data.date}`], ["Our role", data.project.role], ["Accepted on", acc.acceptedAt + ", through the online proposal"]]
  ).filter(Boolean).forEach(([k, v]) => { room(5); doc.setFont("Poppins", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUT); doc.text(k, X, y); doc.setTextColor(...INK); const l = doc.splitTextToSize(v, W - 32); doc.text(l, X + 32, y); y += l.length * 4.2 + 0.8; });
  y += 3;

  tbl(["Summary", "Amount"], [
    [`${primaryLabel}, as selected`, r(c.rt)],
    [c.w !== c.rt ? "Works at your prices" : "Works as accepted", r(c.w)],
    ["Contract value (works), cap", r(CV)],
    [data.project.role + " fee (fixed)", r(FEE)],
    [{ content: "Total, works and fee", styles: { fontStyle: "bold" } }, { content: r(c.w + FEE), styles: { fontStyle: "bold" } }],
    ["GST", "Extra, if applicable"],
  ], { columnStyles: { 1: { halign: "right", cellWidth: 40 } } });

  head("Section summary");
  const secHead = ["Section", primaryLabel, ...vendors.map((v) => v.name), "Your price"];
  const secBody = Object.keys(S).map((k) => {
    let si = 0; m.L.forEach((x, i) => { if (x[0] === k) si += m.ISW[i]; });
    const vCells = vendors.map((v) => {
      let sv = 0; m.L.forEach((x, i) => { if (x[0] === k) sv += v.amounts[i] || 0; });
      return fmt(sv);
    });
    return [`${k}. ${S[k]}`, fmt(si), ...vCells, st.sp[k] != null ? fmt(st.sp[k]) : ""];
  }).concat([[
    { content: "Total", styles: { fontStyle: "bold" } },
    fmt(m.ISWT),
    ...vendors.map((v) => fmt(v.total)),
    { content: c.w !== c.rt ? fmt(c.w) : "", styles: { fontStyle: "bold" } },
  ]]);
  const secColStyles = {};
  for (let ci = 1; ci < secHead.length; ci++) secColStyles[ci] = { halign: "right" };
  tbl(secHead, secBody, { columnStyles: secColStyles });

  head(isPreviewQ ? "Scope, item by item" : "Accepted scope, item by item");
  let n = 0; const body = [];
  const colSpan = 7 + vendors.length;
  Object.keys(S).forEach((k) => {
    body.push([{ content: `${k}. ${S[k]}` + (st.sp[k] != null ? `   (your price for this section: ₹ ${fmt(st.sp[k])}, in place of the line amounts below)` : ""), colSpan, styles: { fillColor: [236, 233, 227], fontStyle: "bold" } }]);
    m.L.forEach((x, i) => {
      if (x[0] !== k || !st.inc[i]) return;
      const a = c.sugAmt(i);
      const fav = favoredSource(data, m, st, i);
      const selStyle = { fillColor: [234, 245, 252], textColor: [14, 79, 117], fontStyle: "bold" };
      body.push([
        String(++n),
        x[1] + (m.BYLINE[i] || []).filter((s) => st.on[s.id]).map((s) => `\n(${s.title})`).join(""),
        x[2],
        fav.key === "isw" ? { content: fmt(a), styles: selStyle } : fmt(a),
        ...vendors.map((v, idx) =>
          fav.key === `vendor:${idx}`
            ? { content: fmt(v.amounts[i] || 0), styles: selStyle }
            : fmt(v.amounts[i] || 0)
        ),
        fav.key === "client" || fav.key === "section"
          ? { content: st.price[i] != null ? fmt(st.price[i]) : "", styles: selStyle }
          : st.price[i] != null ? fmt(st.price[i]) : "",
        { content: fav.label, styles: { textColor: BLUE, fontStyle: "bold" } },
        { content: fmt(c.eff(i)), styles: { fontStyle: "bold" } },
      ]);
    });
  });
  const scopeHead = ["#", "Item", "Location", primaryLabel, ...vendors.map((v) => v.name), "Your price", "Chosen", "Final"];
  tbl(scopeHead, body, { columnStyles: { 0: { cellWidth: 8 }, 2: { cellWidth: 23 } } });

  const dropped = m.L.map((x, i) => i).filter((i) => (m.L[i][6] > 0 || m.L[i][4] > 0) && !st.inc[i]);
  if (dropped.length) { head("Not included in this acceptance"); dropped.forEach((i) => txt(`• ${m.L[i][1]}, ${m.L[i][2]}`, { sz: 8.6, after: 0.4 })); }
  head("Our fee and payment");
  txt(`Fixed fee of ${r(FEE)} for ${data.project.role}, GST extra if applicable: ` + data.money.feeSchedule.map(([p, a, w]) => `${p}% (${r(a)}) ${w.toLowerCase()}`).join("; ") + ". Works are paid directly to the contractor, only against bills certified by Ina SpaceWorks.", { sz: 8.8, after: 2 });
  head("Terms and conditions");
  (data.terms || []).forEach((t, i) => txt(`${i + 1}. ${t}`, { sz: 8.6, after: 0.8 }));
  txt("Warranty: " + (data.warranty?.items || []).join(", ") + ". " + (data.warranty?.text || ""), { sz: 8.6, after: 1 });
  head("Terms for the contractor, in brief");
  (data.contractorTerms || []).forEach((t, i) => txt(`${i + 1}. ${t}`, { sz: 8.6, after: 0.8 }));
  if (!isPreviewQ) {
    head("Acceptance");
    txt(`Accepted online by ${acc.name} on ${acc.acceptedAt}. This copy records the scope, amounts and terms selected at the time of acceptance.`, { sz: 9, after: 12 });
    room(20); doc.setDrawColor(...MUT); doc.setLineWidth(0.2); doc.line(X, y, X + 62, y); doc.line(X + 90, y, X + 152, y); y += 4.5;
    txt(`For Ina SpaceWorks\n${data.lead.name}, Vice President, Design & Projects`, { sz: 8.2, w: 70 }); y -= 8.8; txt(`Client\n${acc.name}`, { sz: 8.2, x: X + 90, w: 62 });
  }
  const pc = doc.getNumberOfPages();
  for (let p = 1; p <= pc; p++) { doc.setPage(p); doc.setFont("Poppins", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUT); doc.text(`${data.ref} R${data.rev} · ${isPreviewQ ? "Quotation" : "Accepted copy"} (${isA3 ? "A3" : "A4"}) · Page ${p} of ${pc}`, pageW - 25, 22, { align: "right" }); }
  return doc.output("blob");
}
