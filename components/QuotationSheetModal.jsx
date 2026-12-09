"use client";
import { Fragment, useEffect } from "react";
import { LogoLine } from "./Brand";
import { fmt } from "@/lib/format";
import { favoredSource, formatAddress } from "@/lib/quote";

export default function QuotationSheetModal({ open, onClose, data, m, st, c }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const S = m.SECS || {};
  const keys = Object.keys(S);
  const vendors = m.VENDORS || [];
  const primaryLabel = data.primaryLabel || "ISW estimate";
  const CV = data.money?.contractValue || 0;
  const FEE = data.money?.fee || 0;
  const siteAddress = formatAddress(data.client?.defaultAddress || {}) || data.project?.site || "";

  const dropped = m.L.map((x, i) => i).filter((i) => (m.L[i][6] > 0 || m.L[i][4] > 0) && !st.inc[i]);
  let sn = 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ina SpaceWorks Quotation View"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(17, 17, 17, 0.72)",
        backdropFilter: "blur(3px)",
        overflowY: "auto",
        padding: "20px 12px 48px",
      }}
    >
      {/* Top sticky toolbar */}
      <div
        style={{
          maxWidth: 920,
          margin: "0 auto 14px",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          background: "#111111",
          color: "#ffffff",
          padding: "10px 16px",
          borderRadius: 10,
          position: "sticky",
          top: 8,
          zIndex: 10,
          boxShadow: "0 8px 24px rgba(0,0,0,0.28)",
        }}
      >
        <div style={{ fontSize: 13.5, fontWeight: 500 }}>
          <span style={{ color: "#2495D3", fontWeight: 700 }}>{data.ref} Rev {data.rev}</span> · Ina SpaceWorks Quotation Format
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn"
            style={{ minHeight: 34, padding: "5px 14px", fontSize: 12.5, background: "#ffffff", color: "#111111" }}
            onClick={onClose}
          >
            Close ✕
          </button>
        </div>
      </div>

      {/* A4 Letterhead Sheet */}
      <div
        style={{
          maxWidth: 920,
          margin: "0 auto",
          background: "#ffffff",
          color: "#111111",
          borderRadius: 6,
          boxShadow: "0 18px 48px rgba(0,0,0,0.32)",
          padding: "clamp(20px, 4vw, 48px)",
          fontFamily: "'Poppins', sans-serif",
          position: "relative",
          overflow: "hidden",
          userSelect: "none",
        }}
      >
        {/* Centered Ina "i" watermark down each section */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: "120px 0",
            pointerEvents: "none",
            userSelect: "none",
            zIndex: 5,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-around",
            opacity: 0.08,
          }}
        >
          {Array.from({ length: Math.max(4, keys.length) }).map((_, idx) => (
            <svg key={idx} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 70" width={92} height={146}>
              <path d="M23.50 15.35L0.00 15.35L0.49 15.76L27.20 38.98L27.20 69.37L43.53 69.37L43.53 31.90Z" fill="#2495D3" />
              <circle cx="35.34" cy="9.07" r="9.07" fill="#2495D3" />
            </svg>
          ))}
        </div>
        {/* Letterhead Header */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
            marginBottom: 24,
          }}
        >
          <LogoLine />
          <div style={{ fontSize: 11.5, color: "#6b6b6b", textAlign: "right" }}>
            {data.ref} R{data.rev} · Quotation · {data.date}
          </div>
        </div>

        {/* Title */}
        <h2 style={{ fontSize: "clamp(24px, 3vw, 32px)", fontWeight: 300, margin: "0 0 4px", color: "#111111" }}>
          Quotation
        </h2>
        <div style={{ fontSize: "clamp(16px, 2vw, 20px)", fontWeight: 700, margin: "0 0 18px", color: "#111111" }}>
          {data.project?.title?.replace(/\.$/, "")}
        </div>

        {/* Metadata */}
        <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", rowGap: 5, columnGap: 12, fontSize: 12.5, marginBottom: 22 }}>
          <span style={{ color: "#6b6b6b" }}>Client</span>
          <span>{data.client?.name}</span>
          <span style={{ color: "#6b6b6b" }}>Site</span>
          <span>{siteAddress}</span>
          <span style={{ color: "#6b6b6b" }}>Proposal</span>
          <span>{data.ref} Rev {data.rev}, dated {data.date}</span>
          <span style={{ color: "#6b6b6b" }}>Our role</span>
          <span>{data.project?.role}</span>
        </div>

        {/* Summary Table */}
        <div style={{ overflowX: "auto", marginBottom: 24 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: "#2495D3", color: "#ffffff" }}>
                <th style={{ textAlign: "left", padding: "8px 10px", border: "1px solid #d6d2cb" }}>Summary</th>
                <th style={{ textAlign: "right", padding: "8px 10px", border: "1px solid #d6d2cb", width: 170 }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {[
                [`${primaryLabel}, as selected`, `₹ ${fmt(c.rt)}`, false],
                [c.w !== c.rt ? "Works at your prices" : "Works as selected", `₹ ${fmt(c.w)}`, false],
                ["Contract value (works), cap", `₹ ${fmt(CV)}`, false],
                [`${data.project?.role} fee (fixed)`, `₹ ${fmt(FEE)}`, false],
                ["Total, works and fee", `₹ ${fmt(c.w + FEE)}`, true],
                ["GST", "Extra, if applicable", false],
              ].map(([label, val, bold]) => (
                <tr key={label} style={{ fontWeight: bold ? 700 : 400 }}>
                  <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb" }}>{label}</td>
                  <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb", textAlign: "right" }}>{val}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Section Summary */}
        <h3 style={{ fontSize: 16, fontWeight: 700, margin: "24px 0 10px", color: "#111111" }}>
          Section summary
          <span style={{ display: "block", width: 46, height: 2.5, background: "#2495D3", marginTop: 4 }} />
        </h3>
        <div style={{ overflowX: "auto", marginBottom: 24 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: "#2495D3", color: "#ffffff" }}>
                <th style={{ textAlign: "left", padding: "8px 10px", border: "1px solid #d6d2cb" }}>Section</th>
                <th style={{ textAlign: "right", padding: "8px 10px", border: "1px solid #d6d2cb" }}>{primaryLabel}</th>
                {vendors.map((v) => (
                  <th key={v.name} style={{ textAlign: "right", padding: "8px 10px", border: "1px solid #d6d2cb" }}>{v.name}</th>
                ))}
                <th style={{ textAlign: "right", padding: "8px 10px", border: "1px solid #d6d2cb" }}>Your price</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const si = m.L.reduce((acc, x, i) => (x[0] === k ? acc + m.ISW[i] : acc), 0);
                return (
                  <tr key={k}>
                    <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb" }}>{k}. {S[k]}</td>
                    <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb", textAlign: "right" }}>{fmt(si)}</td>
                    {vendors.map((v) => {
                      const sv = m.L.reduce((acc, x, i) => (x[0] === k ? acc + (v.amounts[i] || 0) : acc), 0);
                      return (
                        <td key={v.name} style={{ padding: "7px 10px", border: "1px solid #d6d2cb", textAlign: "right" }}>{fmt(sv)}</td>
                      );
                    })}
                    <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb", textAlign: "right" }}>
                      {st.sp[k] != null ? fmt(st.sp[k]) : ""}
                    </td>
                  </tr>
                );
              })}
              <tr style={{ fontWeight: 700 }}>
                <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb" }}>Total</td>
                <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb", textAlign: "right" }}>{fmt(m.ISWT)}</td>
                {vendors.map((v) => (
                  <td key={v.name} style={{ padding: "7px 10px", border: "1px solid #d6d2cb", textAlign: "right" }}>{fmt(v.total)}</td>
                ))}
                <td style={{ padding: "7px 10px", border: "1px solid #d6d2cb", textAlign: "right" }}>
                  {c.w !== c.rt ? fmt(c.w) : ""}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Scope, item by item */}
        <h3 style={{ fontSize: 16, fontWeight: 700, margin: "24px 0 10px", color: "#111111" }}>
          Scope, item by item
          <span style={{ display: "block", width: 46, height: 2.5, background: "#2495D3", marginTop: 4 }} />
        </h3>
        <div style={{ overflowX: "auto", marginBottom: 24 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ background: "#2495D3", color: "#ffffff" }}>
                <th style={{ padding: "8px 8px", border: "1px solid #d6d2cb", width: 34, textAlign: "left" }}>#</th>
                <th style={{ padding: "8px 8px", border: "1px solid #d6d2cb", textAlign: "left" }}>Item</th>
                <th style={{ padding: "8px 8px", border: "1px solid #d6d2cb", textAlign: "left", width: 105 }}>Location</th>
                <th style={{ padding: "8px 8px", border: "1px solid #d6d2cb", textAlign: "right", width: 92 }}>{primaryLabel}</th>
                {vendors.map((v) => (
                  <th key={v.name} style={{ padding: "8px 8px", border: "1px solid #d6d2cb", textAlign: "right", width: 92 }}>{v.name}</th>
                ))}
                <th style={{ padding: "8px 8px", border: "1px solid #d6d2cb", textAlign: "right", width: 84 }}>Your price</th>
                <th style={{ padding: "8px 8px", border: "1px solid #d6d2cb", textAlign: "left", width: 92 }}>Chosen</th>
                <th style={{ padding: "8px 8px", border: "1px solid #d6d2cb", textAlign: "right", width: 88 }}>Final</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const lineIndices = m.L.map((_, i) => i).filter((i) => m.L[i][0] === k && st.inc[i]);
                if (!lineIndices.length) return null;
                return (
                  <Fragment key={k}>
                    <tr>
                      <td
                        colSpan={7 + vendors.length}
                        style={{ padding: "7px 8px", border: "1px solid #d6d2cb", background: "#ece9e3", fontWeight: 700 }}
                      >
                        {k}. {S[k]}
                        {st.sp[k] != null ? ` (your price for this section: ₹ ${fmt(st.sp[k])}, in place of the line amounts below)` : ""}
                      </td>
                    </tr>
                    {lineIndices.map((i) => {
                      const x = m.L[i];
                      const a = c.sugAmt(i);
                      const fav = favoredSource(data, m, st, i);
                      const chosenBy = (m.BYLINE[i] || []).filter((s) => st.on[s.id]);
                      const blueCell = { background: "#eaf5fc", color: "#0e4f75", fontWeight: 700 };
                      return (
                        <tr key={i}>
                          <td style={{ padding: "6px 8px", border: "1px solid #d6d2cb", verticalAlign: "top" }}>{++sn}</td>
                          <td style={{ padding: "6px 8px", border: "1px solid #d6d2cb", verticalAlign: "top" }}>
                            {x[1]}
                            {chosenBy.map((s) => (
                              <div key={s.id} style={{ color: "#6b6b6b", fontSize: 11 }}>({s.title})</div>
                            ))}
                          </td>
                          <td style={{ padding: "6px 8px", border: "1px solid #d6d2cb", verticalAlign: "top" }}>{x[2]}</td>
                          <td
                            style={{
                              padding: "6px 8px",
                              border: "1px solid #d6d2cb",
                              textAlign: "right",
                              verticalAlign: "top",
                              ...(fav.key === "isw" ? blueCell : {}),
                            }}
                          >
                            {fmt(a)}
                          </td>
                          {vendors.map((v, idx) => (
                            <td
                              key={v.name}
                              style={{
                                padding: "6px 8px",
                                border: "1px solid #d6d2cb",
                                textAlign: "right",
                                verticalAlign: "top",
                                ...(fav.key === `vendor:${idx}` ? blueCell : {}),
                              }}
                            >
                              {fmt(v.amounts[i] || 0)}
                            </td>
                          ))}
                          <td
                            style={{
                              padding: "6px 8px",
                              border: "1px solid #d6d2cb",
                              textAlign: "right",
                              verticalAlign: "top",
                              ...(fav.key === "client" || fav.key === "section" ? blueCell : {}),
                            }}
                          >
                            {st.price[i] != null ? fmt(st.price[i]) : ""}
                          </td>
                          <td style={{ padding: "6px 8px", border: "1px solid #d6d2cb", verticalAlign: "top", color: "#2495D3", fontWeight: 600 }}>
                            {fav.label}
                          </td>
                          <td style={{ padding: "6px 8px", border: "1px solid #d6d2cb", textAlign: "right", verticalAlign: "top", fontWeight: 600 }}>
                            {fmt(c.eff(i))}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {dropped.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <h3 style={{ fontSize: 15, fontWeight: 700, margin: "18px 0 8px", color: "#111111" }}>
              Not currently included
              <span style={{ display: "block", width: 46, height: 2.5, background: "#2495D3", marginTop: 4 }} />
            </h3>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.6 }}>
              {dropped.map((i) => (
                <li key={i}>{m.L[i][1]}, {m.L[i][2]}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Fee & Terms */}
        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "20px 0 8px", color: "#111111" }}>
          Our fee and payment
          <span style={{ display: "block", width: 46, height: 2.5, background: "#2495D3", marginTop: 4 }} />
        </h3>
        <p style={{ fontSize: 12.5, lineHeight: 1.6, margin: "0 0 16px" }}>
          Fixed fee of ₹ {fmt(FEE)} for {data.project?.role}, GST extra if applicable:{" "}
          {(data.money?.feeSchedule || []).map(([p, a, w]) => `${p}% (₹ ${fmt(a)}) ${String(w).toLowerCase()}`).join("; ")}. Works are paid directly to the contractor, only against bills certified by Ina SpaceWorks.
        </p>

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "20px 0 8px", color: "#111111" }}>
          Terms and conditions
          <span style={{ display: "block", width: 46, height: 2.5, background: "#2495D3", marginTop: 4 }} />
        </h3>
        <ol style={{ margin: "0 0 12px", paddingLeft: 18, fontSize: 12.5, lineHeight: 1.6 }}>
          {(data.terms || []).map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ol>
        {data.warranty?.text && (
          <p style={{ fontSize: 12.5, lineHeight: 1.6, margin: "0 0 16px" }}>
            Warranty: {(data.warranty?.items || []).join(", ")}. {data.warranty.text}
          </p>
        )}

        {/* Letterhead Footer */}
        <div
          style={{
            marginTop: 32,
            paddingTop: 18,
            borderTop: "1px solid #e7e2da",
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "flex-end",
            gap: 16,
          }}
        >
          <div>
            <div style={{ fontSize: 12.5, letterSpacing: "0.02em", color: "#6b6b6b", marginBottom: 6 }}>
              <span style={{ marginRight: 14 }}>design<b style={{ color: "#111111", fontWeight: 500 }}>works</b></span>
              <span style={{ marginRight: 14 }}>build<b style={{ color: "#111111", fontWeight: 500 }}>works</b></span>
              <span style={{ marginRight: 14 }}>manage<b style={{ color: "#111111", fontWeight: 500 }}>works</b></span>
              <span>care<b style={{ color: "#111111", fontWeight: 500 }}>works</b></span>
            </div>
            <div style={{ fontSize: 11.5, color: "#6b6b6b", lineHeight: 1.5 }}>
              1st Floor, C-Wing, MBC Park, G.B. Road, Kasarvadavli, Thane West 400 615
              <br />
              +91 9156 802 555 · evolve@inaspaceworks.com · inaspaceworks.com
            </div>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: "#111111", marginTop: 4 }}>
              An interior vertical of Ina TechFM
            </div>
          </div>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 70" width={36} height={58} aria-hidden="true" style={{ opacity: 0.16 }}>
            <path d="M23.50 15.35L0.00 15.35L0.49 15.76L27.20 38.98L27.20 69.37L43.53 69.37L43.53 31.90Z" fill="#2495D3" />
            <circle cx="35.34" cy="9.07" r="9.07" fill="#2495D3" />
          </svg>
        </div>
      </div>
    </div>
  );
}
