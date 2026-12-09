"use client";
import { Fragment, useState } from "react";
import * as XLSX from "xlsx";
import { useQuote } from "./QuoteProvider";
import MoneyInput from "./MoneyInput";
import { Divider } from "./Brand";
import QuotationSheetModal from "./QuotationSheetModal";
import { fmt } from "@/lib/format";
import { favoredSource } from "@/lib/quote";

const rt = (q, r, u) => (q ? `${q.toLocaleString("en-IN")} ${u} × ₹${fmt(r)}` : "—");

export function TotalBar() {
  const { data, m, c } = useQuote();
  const CV = data.money.contractValue, d = c.w - CV;
  return (
    <div className="qbar" aria-live="polite"><div className="wrap qb">
      <div><span className="qlb">Works as selected</span><b className="num">₹ {fmt(c.w)}</b></div>
      <div className="mt">
        <div className="meter"><i className={d > 0 ? "over" : ""} style={{ width: Math.min(100, (c.w / (m.FULL || 1)) * 100).toFixed(1) + "%" }} /><b style={{ left: ((CV / (m.FULL || 1)) * 100).toFixed(1) + "%" }} /></div>
        <span>
          {Math.round(Math.abs(d)) === 0
            ? <>Matches the ₹{fmt(CV)} contract value</>
            : <><b>₹ {fmt(Math.abs(d))}</b> {d > 0 ? "above" : "within"} the ₹{fmt(CV)} contract value</>}
        </span>
      </div>
    </div></div>
  );
}

export default function Quotation() {
  const { data, m, st, c, toggleLine, setSuggestion, setPrice, setSectionPrice, pickPrice, pickAll, applyAll, fullScope } = useQuote();
  const keys = Object.keys(m.SECS);
  const vendors = m.VENDORS || [];
  const primaryLabel = data.primaryLabel || "ISW estimate";
  const [open, setOpen] = useState({});
  const [viewSheet, setViewSheet] = useState(false);
  const allOpen = keys.every((k) => open[k]);
  const toggle = (k) => setOpen((o) => ({ ...o, [k]: !o[k] }));

  const exportCustomExcel = () => {
    const header = ["#", "Section", "Item", "Location", "Unit", "Included", `${primaryLabel} ₹`, ...vendors.map((v) => `${v.name} ₹`), "Your Price ₹", "Favored Choice", "Final Amount ₹"];
    const rows = [header];
    let n = 0;
    m.L.forEach((x, i) => {
      const inc = !!st.inc[i];
      const yp = st.price[i] != null ? st.price[i] : "";
      const fin = c.eff(i);
      const fav = inc ? favoredSource(data, m, st, i).label : "Excluded";
      rows.push([
        ++n,
        `${x[0]}. ${m.SECS[x[0]] || ""}`,
        x[1],
        x[2],
        x[3],
        inc ? "Yes" : "No",
        m.ISW[i],
        ...vendors.map((v) => v.amounts[i] || 0),
        yp,
        fav,
        fin,
      ]);
    });
    rows.push(["", "", "", "", "", "", m.ISWT, ...vendors.map((v) => v.total), "", "Total Works", c.w]);
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Customised BOQ");
    XLSX.writeFile(wb, `ISW_${data.slug}_Customised_BOQ.xlsx`);
  };

  let sn = 0;
  return (
    <section className="band greyband" id="quote"><div className="wrap">
      <h2 className="t2 c">Quotation</h2>
      <Divider />
      <div className="qhead">
        <div><b>Client name:</b> {data.client.name}</div><div><b>Date:</b> {data.date}</div>
        <div><b>Site address:</b> {data.client.defaultAddress?.flat ? `Flat ${data.client.defaultAddress.flat}, ` : ""}{data.client.defaultAddress?.building ? `${data.client.defaultAddress.building}, ` : ""}{data.project.site}</div><div><b>Proposal:</b> {data.ref} Rev {data.rev}</div>
        <div><b>Our role:</b> {data.project.role}</div><div><b>Contract value (works):</b> ₹{fmt(data.money.contractValue)}, GST extra if applicable</div>
      </div>
      <div className="howto">
        <div><b>Tick or untick</b> any item to include or drop it.</div>
        <div><b>Choose the price you favor:</b> click any price cell ({primaryLabel}{vendors.length ? ` or ${vendors.map((v) => v.name).join(", ")}` : ""}) to select it for your final total.</div>
        <div><b>Your price</b> is blank for you to suggest a custom figure for any line, or for a whole section in its heading row.</div>
      </div>
      <div className="tools">
        <button className="btn sm" type="button" onClick={() => setOpen(Object.fromEntries(keys.map((k) => [k, !allOpen])))}>{allOpen ? "Collapse all" : "Expand all"}</button>
        {vendors.length > 0 && (
          <>
            <button className="btn sm" type="button" onClick={() => pickAll("isw")}>Favor all: {primaryLabel}</button>
            {vendors.map((v, idx) => (
              <button key={v.name} className="btn sm" type="button" onClick={() => pickAll(`vendor:${idx}`)}>Favor all: {v.name}</button>
            ))}
          </>
        )}
        {(data.suggestions || []).length > 0 && <button className="btn sm" type="button" onClick={applyAll}>Apply all suggestions</button>}
        <button className="btn sm" type="button" onClick={fullScope}>Full scope</button>
        <button className="btn sm" type="button" onClick={exportCustomExcel}>Download Excel (.xlsx)</button>
        <button className="btn sm pri" type="button" onClick={() => setViewSheet(true)}>View Quotation</button>
      </div>
      <div className="tw"><table id="qt">
        <thead>
          <tr>
            <th className="ck"><span className="vh">Include</span></th>
            <th className="tl">Item</th>
            <th className="r iw">{primaryLabel} ₹</th>
            {vendors.map((v) => <th key={v.name} className="r tn">{v.name} ₹</th>)}
            <th className="yp">Your price ₹</th>
          </tr>
        </thead>
        {keys.map((k) => {
          const ids = m.L.map((r, i) => i).filter((i) => m.L[i][0] === k);
          const ns = ids.filter((i) => m.BYLINE[i]).length;
          const si = ids.reduce((a, i) => a + m.ISW[i], 0);
          return (
            <tbody key={k} className={open[k] ? "open" : ""}>
              <tr className={"sec" + (st.sp[k] != null ? " yp-on" : "")} tabIndex={0} role="button" aria-expanded={!!open[k]} onClick={() => toggle(k)} onKeyDown={(e) => { if (e.target.tagName !== "INPUT" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(k); } }}>
                <td colSpan={2}><span className="tg">{open[k] ? "–" : "+"}</span>{k}. {m.SECS[k]}{ns ? <span className="chip">{ns} suggestion{ns > 1 ? "s" : ""}</span> : null}</td>
                <td className="r iw" data-l={`${primaryLabel} ₹`}>{fmt(si)}</td>
                {vendors.map((v) => {
                  const sv = ids.reduce((a, i) => a + (v.amounts[i] || 0), 0);
                  return <td key={v.name} className="r tn" data-l={`${v.name} ₹`}>{fmt(sv)}</td>;
                })}
                {(() => {
                  const secLive = c.secEff ? c.secEff(k) : ids.reduce((a, i) => a + c.eff(i), 0);
                  const secChanged = st.sp[k] != null || ids.some((i) => st.price[i] != null || !st.inc[i] || (st.pick && st.pick[i]));
                  return (
                    <td className={"yp sp" + (st.sp[k] != null ? " on" : "")} data-l="Your price ₹">
                      <MoneyInput
                        value={st.sp[k]}
                        onChange={(v) => setSectionPrice(k, v)}
                        label={"Your price for " + m.SECS[k]}
                        placeholder={secChanged ? `= ₹ ${fmt(secLive)}` : "Enter ₹"}
                      />
                    </td>
                  );
                })()}
              </tr>
              {ids.map((i) => {
                const r = m.L[i], sg = m.BYLINE[i], note = data.lineNotes?.[i];
                const fav = favoredSource(data, m, st, i);
                sn++;
                return (
                  <tr key={i} className={"it" + (sg ? " hl" : "") + (!st.inc[i] ? " off" : "") + (st.price[i] != null ? " yp-on" : "")}>
                    <td className="ck"><input type="checkbox" checked={st.inc[i]} onChange={(e) => toggleLine(i, e.target.checked)} aria-label={`Include ${r[1]}, ${r[2]}`} /></td>
                    <td className="nm">
                      <span className="nmt"><span className="no">{sn}.</span> {r[1]}</span><span className="mo">{r[2]}</span>
                      <span className="rates">
                        <span>{primaryLabel}: {rt(r[6], r[7], r[3])}</span>
                        {vendors.map((v) => {
                          const vr = v.rates?.[i] || [0, 0];
                          const vAmt = v.amounts?.[i] || 0;
                          return <span key={v.name}>{v.name}: {vAmt ? rt(vr[0], vr[1], r[3]) : "not priced"}</span>;
                        })}
                        <span className="fav-tag">Chosen: <b>{fav.label}</b></span>
                      </span>
                      {note && <span className="xnote">{note}</span>}
                      {sg && sg.map((s) => (
                        <span key={s.id} className={"sgl" + (st.on[s.id] ? " on" : "")}><span className="stx">{s.title}</span>
                          <button type="button" className="ub" onClick={() => setSuggestion(s.id, !st.on[s.id])}>{st.on[s.id] ? "Undo" : "Apply"}</button></span>
                      ))}
                    </td>
                    <td
                      className={"r iw pickable" + (fav.key === "isw" ? " fav" : "")}
                      data-l={`${primaryLabel} ₹`}
                      role="button"
                      tabIndex={0}
                      title={`Favor ${primaryLabel} for this item`}
                      onClick={() => pickPrice(i, "isw")}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickPrice(i, "isw"); } }}
                    >
                      {m.ISW[i] ? fmt(m.ISW[i]) : "—"}
                    </td>
                    {vendors.map((v, idx) => {
                      const vAmt = v.amounts?.[i] || 0;
                      const vKey = `vendor:${idx}`;
                      return (
                        <td
                          key={v.name}
                          className={"r tn pickable" + (fav.key === vKey ? " fav" : "")}
                          data-l={`${v.name} ₹`}
                          role="button"
                          tabIndex={0}
                          title={`Favor ${v.name} for this item`}
                          onClick={() => pickPrice(i, vKey)}
                          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickPrice(i, vKey); } }}
                        >
                          {vAmt ? fmt(vAmt) : "—"}
                        </td>
                      );
                    })}
                    <td className="yp"><MoneyInput value={st.price[i]} onChange={(v) => setPrice(i, v)} label={`Your price for ${r[1]}, ${r[2]}`} /></td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
        <tbody>
          <tr className="sec tot">
            <td colSpan={2}>Total, all items</td>
            <td className="r iw" data-l={`${primaryLabel} ₹`}>{fmt(m.ISWT)}</td>
            {vendors.map((v) => <td key={v.name} className="r tn" data-l={`${v.name} ₹`}>{fmt(v.total)}</td>)}
            <td className="r yt" data-l="Selected Total ₹"><b>{fmt(c.w)}</b></td>
          </tr>
          {data.money.fee > 0 && (
            <tr className="sec fee">
              <td colSpan={2 + vendors.length}>J. {data.project.role} fee <span className="cnt">(fixed)</span></td>
              <td className="r iw"><b>{fmt(data.money.fee)}</b></td>
              <td className="yp0" />
            </tr>
          )}
        </tbody>
      </table></div>
      <p className="note">Figures are based on the uploaded BOQ estimate{vendors.length ? ` and vendor comparison (${vendors.map((v) => v.name).join(", ")})` : ""}. Billing is on measured quantities.</p>
      <div className="qfoot">
        <div className="facts"><b>Carpet area:</b><span>{data.project.carpetArea}</span><b>Time on site:</b><span>{data.project.timeOnSite}</span><b>Validity:</b><span>{data.validDays} days from {data.date}</span></div>
        <table className="totals"><tbody>
          {[
            [`${primaryLabel}, all items`, m.ISWT, "ref"],
            ...vendors.map((v) => [`${v.name}, all items`, v.total, "ref"]),
            [c.anyClient ? "Works at your prices" : "Works as selected", c.w],
            ["Contract value (works)", data.money.contractValue, "cv"],
            ...(data.money.fee > 0
              ? [["Our fee (fixed)", data.money.fee], ["Total, works and fee", c.w + data.money.fee, "gt"]]
              : [["Total", c.w, "gt"]]),
          ].map(([t, v, cl]) => (
            <tr key={t} className={cl || ""}><td>{t}</td><td className="r">₹ {fmt(v)}</td></tr>
          ))}
          <tr className="g"><td>GST</td><td className="r">Extra, if applicable</td></tr>
        </tbody></table>
      </div>
      <QuotationSheetModal open={viewSheet} onClose={() => setViewSheet(false)} data={data} m={m} st={st} c={c} />
    </div></section>
  );
}

export function Options() {
  const { data, m, st, setSuggestion, summary } = useQuote();
  if (!(data.suggestions || []).length) return null;
  const save = (s) => Object.entries(s.effects).reduce((a, [i, v]) => a + (m.ISW[i] || m.BASE[i]) - v, 0);
  const wa = `https://wa.me/${data.company?.whatsapp || ""}?text=${encodeURIComponent(summary())}`;
  return (
    <section className="band" id="options"><div className="wrap">
      <div className="c"><h2 className="t2">Value <b>options</b></h2><Divider />
        <p className="lead2">The full scope comes to ₹{fmt(m.FULL)}. These changes help align with the ₹{fmt(data.money.contractValue)} contract value.</p></div>
      <div className="narrow">
        {data.suggestions.map((g) => (
          <Fragment key={g.tier}>
            <div className="tier"><h3>{g.tier}</h3><p>{g.intro}</p></div>
            {g.items.map((s) => (
              <div key={s.id} className={"opt" + (st.on[s.id] ? " on" : "")}>
                <label className="ck"><input type="checkbox" checked={!!st.on[s.id]} onChange={(e) => setSuggestion(s.id, e.target.checked)} /><span>{s.title}</span></label>
                <div className="sav">− ₹{fmt(save(s))}</div>
                <p>{s.detail}</p>
              </div>
            ))}
          </Fragment>
        ))}
        <div className="c" style={{ marginTop: 28 }}><a className="btn" href={wa} target="_blank" rel="noreferrer">Send selection on WhatsApp</a></div>
      </div>
    </div></section>
  );
}
