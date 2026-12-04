// Pure helpers for the quotation. A "line" is
// [section, item, location, unit, recQty, recRate, iswQty, iswRate, tanishkaQty, tanishkaRate].
export function buildModel(data) {
  const L = data.lines || [];
  const ISW = L.map((r) => (r[6] || 0) * (r[7] || 0));
  const BASE = L.map((r, i) => ((r[4] || 0) * (r[5] || 0)) || ISW[i]);
  const TAN = L.map((r) => (r[8] || 0) * (r[9] || 0));
  const SUG = [];
  (data.suggestions || []).forEach((g) => (g.items || []).forEach((s) => SUG.push({ ...s, tier: g.tier })));
  const BYLINE = {};
  SUG.forEach((s) => Object.keys(s.effects || {}).forEach((i) => (BYLINE[i] = BYLINE[i] || []).push(s)));
  const sum = (a) => a.reduce((x, y) => x + y, 0);

  const VENDORS = Array.isArray(data.vendors)
    ? data.vendors.map((v) => ({
        name: v.name || "Vendor",
        amounts: v.amounts || L.map(() => 0),
        rates: v.rates || L.map(() => [0, 0]),
        total: v.total != null ? v.total : sum(v.amounts || []),
      }))
    : TAN.some((x) => x > 0)
      ? [{ name: "Tanishka quote", amounts: TAN, rates: L.map((r) => [r[8], r[9]]), total: sum(TAN) }]
      : [];

  return {
    L,
    BASE,
    ISW,
    TAN,
    VENDORS,
    SUG,
    BYLINE,
    FULL: sum(ISW) || sum(BASE),
    ISWT: sum(ISW),
    TANT: sum(TAN),
    SECS: data.sections || {},
  };
}

// Default state: every active line in, every suggestion applied, primary estimate favored.
export function initialState(m) {
  const st = { inc: m.L.map((r) => (r[6] > 0 || r[4] > 0 || r[7] > 0 || r[5] > 0)), on: {}, price: {}, sp: {}, pick: {} };
  m.SUG.forEach((s) => {
    st.on[s.id] = true;
    Object.entries(s.effects).forEach(([i, v]) => { if (v === 0) st.inc[i] = false; });
  });
  return st;
}

export function favoredSource(data, m, st, i) {
  if (st.price?.[i] != null) return { key: "custom", label: "Your price" };
  const p = st.pick?.[i];
  if (p && p.startsWith("vendor:")) {
    const idx = Number(p.split(":")[1]);
    const v = m.VENDORS?.[idx];
    if (v) return { key: p, label: v.name, vendorIdx: idx };
  }
  return { key: "isw", label: data.primaryLabel || "ISW estimate" };
}

export function calc(m, st) {
  const sugAmt = (i) => {
    let v = m.ISW[i] || m.BASE[i];
    (m.BYLINE[i] || []).forEach((s) => { if (st.on[s.id]) v = Math.min(v, s.effects[i]); });
    return v;
  };
  const favAmt = (i) => {
    const p = st.pick?.[i];
    if (p && p.startsWith("vendor:")) {
      const idx = Number(p.split(":")[1]);
      const vAmt = m.VENDORS?.[idx]?.amounts?.[i];
      if (vAmt != null) return vAmt;
    }
    return sugAmt(i);
  };
  const eff = (i) => (!st.inc[i] ? 0 : st.price[i] != null ? st.price[i] : favAmt(i));
  const keys = Object.keys(m.SECS);
  const recSec = (k) => m.L.reduce((a, r, i) => a + (r[0] === k && st.inc[i] ? favAmt(i) : 0), 0);
  const lineSec = (k) => m.L.reduce((a, r, i) => a + (r[0] === k ? eff(i) : 0), 0);
  const yourSec = (k) => (st.sp[k] != null ? st.sp[k] : lineSec(k));
  const rt = keys.reduce((a, k) => a + recSec(k), 0);
  const w = keys.reduce((a, k) => a + yourSec(k), 0);
  const anyClient = Object.keys(st.price).length + Object.keys(st.sp).length + Object.keys(st.pick || {}).length > 0;
  return { sugAmt, favAmt, eff, recSec, lineSec, yourSec, rt, w, anyClient };
}

export function applySuggestion(m, st, id, on) {
  const s = m.SUG.find((x) => x.id === id);
  const inc = [...st.inc];
  Object.entries(s.effects).forEach(([i, v]) => { if (v === 0) inc[i] = !on; });
  return { ...st, inc, on: { ...st.on, [id]: on } };
}

export function summaryText(data, m, st, c) {
  const f = (n) => Math.round(n).toLocaleString("en-IN");
  const lines = [`Proposal ${data.ref} R${data.rev}, ${data.client.name}`, `Works as selected: ₹${f(c.w)} (contract value ₹${f(data.money.contractValue)})`, ""];

  // Breakdown of favored prices chosen by the client
  const counts = {};
  const nonDefaultPicks = [];
  m.L.forEach((r, i) => {
    if (!st.inc[i]) return;
    const src = favoredSource(data, m, st, i);
    counts[src.label] = (counts[src.label] || 0) + 1;
    if (src.key !== "isw") {
      nonDefaultPicks.push(`- ${r[1]} (${r[2]}): ${src.label} — ₹${f(c.eff(i))}`);
    }
  });
  lines.push("Favored pricing summary: " + Object.entries(counts).map(([k, v]) => `${k} (${v} items)`).join(", "));
  if (nonDefaultPicks.length) {
    lines.push("Selected vendor / custom prices:");
    nonDefaultPicks.forEach((l) => lines.push(l));
  }

  const off = m.SUG.filter((s) => !st.on[s.id]);
  if (off.length) { lines.push("Keep as originally designed:"); off.forEach((s) => lines.push("- " + s.title)); }
  const dr = m.L.map((r, i) => i).filter((i) => (m.L[i][6] > 0 || m.L[i][4] > 0) && !st.inc[i] && !(m.BYLINE[i] || []).some((s) => st.on[s.id] && s.effects[i] === 0));
  if (dr.length) { lines.push("Drop:"); dr.forEach((i) => lines.push(`- ${m.L[i][1]} (${m.L[i][2]})`)); }
  const sk = Object.keys(st.sp);
  if (sk.length) { lines.push("My price per section:"); sk.forEach((k) => lines.push(`- ${k}. ${m.SECS[k]}: ₹${f(st.sp[k])}`)); }
  if (!off.length && !dr.length && !nonDefaultPicks.length && !sk.length) lines.push("No changes to the primary estimate.");
  return lines.join("\n");
}

export function formatAddress(a) {
  return [`Flat ${a.flat}, Floor ${a.floor}`, a.building, a.location, a.landmark ? "Near " + a.landmark : "", a.details, `${a.city}, ${a.state} ${a.pin}`]
    .filter(Boolean).join(", ");
}
