"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuote } from "./QuoteProvider";
import { fmt } from "@/lib/format";
import { favoredSource } from "@/lib/quote";

export default function ReworkReviewModal({ open, onClose, rework, slug, rev, onIssued }) {
  const { data, m } = useQuote();
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [staffNote, setStaffNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // Track per-line decisions: { [index]: { inc: boolean, amount: number } }
  const initialDecisions = useMemo(() => {
    const cs = rework?.clientState || {};
    const secOverride = cs.sp || {};
    const out = {};
    m.L.forEach((x, i) => {
      const origAmt = m.ISW[i] || 0;
      const inc = cs.inc ? cs.inc[i] !== false : true;
      let clientAmt = origAmt;
      if (!inc) {
        clientAmt = 0;
      } else if (cs.price && cs.price[i] != null) {
        clientAmt = Number(cs.price[i]);
      } else if (cs.pick && cs.pick[i] && cs.pick[i].startsWith("vendor:")) {
        const vIdx = Number(cs.pick[i].split(":")[1]);
        clientAmt = m.VENDORS?.[vIdx]?.amounts?.[i] ?? origAmt;
      }
      const k = x[0];
      const hasSecOverride = secOverride[k] != null;
      out[i] = {
        origAmt,
        clientInc: inc,
        clientAmt,
        changed: !inc || (cs.price && cs.price[i] != null) || Boolean(cs.pick && cs.pick[i]) || hasSecOverride,
        finalInc: inc,
        finalAmt: inc ? clientAmt : 0,
      };
    });
    return out;
  }, [m, rework]);

  const [decisions, setDecisions] = useState(initialDecisions);

  useEffect(() => {
    setDecisions(initialDecisions);
  }, [initialDecisions]);

  if (!open || !rework) return null;

  const origTotal = m.ISWT || 0;
  const clientTotal = rework.clientWorksTotal != null ? rework.clientWorksTotal : origTotal;
  const finalTotal = Object.values(decisions).reduce(
    (s, d) => s + (d.finalInc ? Number(d.finalAmt || 0) : 0),
    0
  );
  const nextRev = (Number(rev) || 1) + 1;

  const setItemFinal = (i, patch) => {
    setDecisions((prev) => ({
      ...prev,
      [i]: { ...prev[i], ...patch },
    }));
  };

  const applyAllClient = () => {
    setDecisions((prev) => {
      const next = {};
      Object.keys(prev).forEach((k) => {
        const d = prev[k];
        next[k] = { ...d, finalInc: d.clientInc, finalAmt: d.clientInc ? d.clientAmt : 0 };
      });
      return next;
    });
  };

  const resetAllIsw = () => {
    setDecisions((prev) => {
      const next = {};
      Object.keys(prev).forEach((k) => {
        const d = prev[k];
        next[k] = { ...d, finalInc: true, finalAmt: d.origAmt };
      });
      return next;
    });
  };

  const submitRevision = async () => {
    setBusy(true);
    setErr("");
    try {
      const lineOverrides = Object.entries(decisions).map(([idx, d]) => ({
        index: Number(idx),
        include: d.finalInc,
        amount: d.finalInc ? Number(d.finalAmt || 0) : 0,
      }));
      const res = await fetch("/api/panel/rework-revision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          reworkId: rework.id,
          applyClientPrices: false,
          lineOverrides,
          staffNote: staffNote.trim(),
          mode: "publish",
          notifyClient: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not issue revised proposal.");
      onIssued?.(json);
      onClose();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const rowsToShow = m.L.map((x, i) => ({ x, i, d: decisions[i] || {} })).filter(
    ({ d }) => !onlyChanged || d.changed
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Review Client Rework Comparison"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1300,
        background: "rgba(17,17,17,0.75)",
        overflowY: "auto",
        padding: "20px 12px 48px",
      }}
    >
      <div
        style={{
          maxWidth: 1080,
          margin: "0 auto",
          background: "#ffffff",
          color: "#111111",
          borderRadius: 12,
          padding: "20px 22px",
          boxShadow: "0 20px 48px rgba(0,0,0,0.35)",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, borderBottom: "1px solid #e7e2da", paddingBottom: 12 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", color: "#2495D3", textTransform: "uppercase" }}>
              Rework Comparison &amp; Final Pricing Editor · {data.ref} Rev {rev} → Rev {nextRev}
            </div>
            <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 600 }}>
              Review Client Changes ({rework.clientName})
            </h2>
          </div>
          <button type="button" className="btn" style={{ minHeight: 34, padding: "5px 12px", fontSize: 12 }} onClick={onClose}>
            Close ✕
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, marginTop: 14 }}>
          <div style={{ background: "#faf8f5", border: "1px solid #e7e2da", borderRadius: 8, padding: "10px 12px" }}>
            <div style={{ fontSize: 11, color: "#6b6b6b" }}>Our Original Total</div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>₹ {fmt(origTotal)}</div>
          </div>
          <div style={{ background: "#fee2e2", border: "1px solid #fca5a5", borderRadius: 8, padding: "10px 12px", color: "#991b1b" }}>
            <div style={{ fontSize: 11 }}>Client Suggested Total</div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>₹ {fmt(clientTotal)}</div>
          </div>
          <div style={{ background: "#eaf5fc", border: "1px solid #93c5fd", borderRadius: 8, padding: "10px 12px", color: "#0e4f75" }}>
            <div style={{ fontSize: 11 }}>Your Revised Total (Rev {nextRev})</div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>₹ {fmt(finalTotal)}</div>
          </div>
        </div>

        {rework.note && (
          <div style={{ marginTop: 12, padding: "8px 12px", background: "#fff8dc", border: "1px solid #fde68a", borderRadius: 8, fontSize: 13 }}>
            <strong>Client Note:</strong> &ldquo;{rework.note}&rdquo;
          </div>
        )}

        {/* Controls */}
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 14 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="btn" style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }} onClick={() => setOnlyChanged((v) => !v)}>
              {onlyChanged ? "Show All Items" : "Show Only Client Changes"}
            </button>
            <button type="button" className="btn" style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }} onClick={applyAllClient}>
              Accept All Client Prices
            </button>
            <button type="button" className="btn" style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }} onClick={resetAllIsw}>
              Reset All to ISW Original
            </button>
          </div>
          <span style={{ fontSize: 12, color: "#6b6b6b" }}>
            Showing {rowsToShow.length} of {m.L.length} items (client changes in light red)
          </span>
        </div>

        {/* Comparison Table */}
        <div style={{ overflowX: "auto", maxHeight: "48vh", marginTop: 10, border: "1px solid #e7e2da", borderRadius: 8 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: "#2495D3", color: "#fff", position: "sticky", top: 0, zIndex: 2 }}>
                <th style={{ padding: "8px 8px", textAlign: "left", width: 34 }}>#</th>
                <th style={{ padding: "8px 8px", textAlign: "left" }}>Item &amp; Location</th>
                <th style={{ padding: "8px 8px", textAlign: "right", width: 110 }}>ISW Original ₹</th>
                <th style={{ padding: "8px 8px", textAlign: "right", width: 130 }}>Client Change ₹</th>
                <th style={{ padding: "8px 8px", textAlign: "left", width: 280 }}>Your Final Price (Rev {nextRev})</th>
              </tr>
            </thead>
            <tbody>
              {rowsToShow.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: 18, textAlign: "center", color: "#6b6b6b" }}>
                    No line-level changes detected. Click &ldquo;Show All Items&rdquo; to customize any item manually.
                  </td>
                </tr>
              ) : (
                rowsToShow.map(({ x, i, d }) => {
                  const cs = rework.clientState || {};
                  const fav = favoredSource(data, m, { inc: cs.inc || [], on: cs.on || {}, price: cs.price || {}, sp: cs.sp || {}, pick: cs.pick || {} }, i);
                  return (
                    <tr key={i} style={{ borderBottom: "1px solid #eee" }}>
                      <td style={{ padding: "7px 8px", verticalAlign: "top" }}>{i + 1}</td>
                      <td style={{ padding: "7px 8px", verticalAlign: "top" }}>
                        <div style={{ fontWeight: 500 }}>{x[1]}</div>
                        <div style={{ fontSize: 11, color: "#6b6b6b" }}>
                          {x[0]}. {m.SECS?.[x[0]]} · {x[2]}
                        </div>
                      </td>
                      <td style={{ padding: "7px 8px", textAlign: "right", verticalAlign: "top" }}>
                        {fmt(d.origAmt)}
                      </td>
                      <td
                        style={{
                          padding: "7px 8px",
                          textAlign: "right",
                          verticalAlign: "top",
                          background: d.changed ? "#fee2e2" : "transparent",
                          color: d.changed ? "#991b1b" : "#111111",
                          fontWeight: d.changed ? 700 : 400,
                        }}
                      >
                        {!d.clientInc ? "Excluded" : `₹ ${fmt(d.clientAmt)}`}
                        {d.changed && (
                          <div style={{ fontSize: 10.5, fontWeight: 500 }}>
                            {!d.clientInc ? "Dropped by client" : fav.label}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "7px 8px", verticalAlign: "top" }}>
                        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5 }}>
                            <input
                              type="checkbox"
                              checked={!!d.finalInc}
                              onChange={(e) => setItemFinal(i, { finalInc: e.target.checked })}
                            />
                            Incl
                          </label>
                          <input
                            type="number"
                            disabled={!d.finalInc}
                            value={d.finalInc ? d.finalAmt : 0}
                            onChange={(e) => setItemFinal(i, { finalAmt: Number(e.target.value || 0) })}
                            style={{ width: 96, padding: "4px 6px", borderRadius: 5, border: "1px solid #cbd5e1", fontSize: 12.5, textAlign: "right" }}
                          />
                          <button
                            type="button"
                            onClick={() => setItemFinal(i, { finalInc: d.clientInc, finalAmt: d.clientAmt })}
                            style={{ fontSize: 11, padding: "3px 6px", borderRadius: 4, border: "1px solid #fca5a5", background: "#fef2f2", color: "#991b1b", cursor: "pointer" }}
                          >
                            Client
                          </button>
                          <button
                            type="button"
                            onClick={() => setItemFinal(i, { finalInc: true, finalAmt: d.origAmt })}
                            style={{ fontSize: 11, padding: "3px 6px", borderRadius: 4, border: "1px solid #bfdbfe", background: "#eff6ff", color: "#1d4ed8", cursor: "pointer" }}
                          >
                            ISW
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Staff Note & Issue Button */}
        <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
          <input
            type="text"
            value={staffNote}
            onChange={(e) => setStaffNote(e.target.value)}
            placeholder="Message to client (e.g. Updated prices as discussed — please review Rev 2)"
            style={{ flex: "1 1 320px", padding: "8px 12px", borderRadius: 8, border: "1px solid #cfc9be", fontSize: 13 }}
          />
          <button
            type="button"
            className="btn pri"
            disabled={busy}
            onClick={submitRevision}
            style={{ minHeight: 38, padding: "8px 18px", fontSize: 13, fontWeight: 600 }}
          >
            {busy ? `Sending Rev ${nextRev}…` : `Save Changes & Send Rev ${nextRev} to Client`}
          </button>
        </div>
        {err && <div className="isw-alert isw-alert-err" style={{ marginTop: 10 }}>{err}</div>}
      </div>
    </div>
  );
}
