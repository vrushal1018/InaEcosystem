"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function ProposalPreviewBar({ slug, initialPageSize = "A4", initialStatus = "published", clientEmail = "" }) {
  const router = useRouter();
  const [instruction, setInstruction] = useState("Fix grammar, spelling, and standardize formatting.");
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [pubStatus, setPubStatus] = useState(initialStatus);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [status, setStatus] = useState("");
  const [calcReport, setCalcReport] = useState(null);
  const [edits, setEdits] = useState({});
  const [copied, setCopied] = useState(false);

  async function publishToClient() {
    setPublishing(true);
    setStatus("");
    try {
      const res = await fetch("/api/panel/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, mode: "publish", notifyClient: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Publish failed");
      setPubStatus("published");
      setStatus(`Published! Client link: ${window.location.origin}${json.clientUrl} (Mail: ${json.mailStatus}, WhatsApp: ${json.whatsappStatus})`);
      router.refresh();
    } catch (e) {
      setStatus("Error: " + e.message);
    } finally {
      setPublishing(false);
    }
  }

  function getEditVal(key, m) {
    return edits[key] || { qty: m.qty ?? "", rate: m.rate ?? "", amt: m.amt ?? "" };
  }

  function setEditField(key, m, field, val) {
    const cur = getEditVal(key, m);
    const next = { ...cur, [field]: val };
    if (field === "qty" || field === "rate") {
      const q = Number(field === "qty" ? val : next.qty);
      const r = Number(field === "rate" ? val : next.rate);
      if (Number.isFinite(q) && Number.isFinite(r) && q > 0 && r >= 0) {
        next.amt = String(Math.round(q * r));
      }
    }
    setEdits((prev) => ({ ...prev, [key]: next }));
  }

  async function saveExcelRow(filename, m) {
    const key = `${filename}:${m.row}`;
    const v = getEditVal(key, m);
    setBusy(true);
    setStatus("");
    try {
      const res = await fetch("/api/panel/update-excel-cell", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          filename,
          excelRow: m.row,
          qty: v.qty,
          rate: v.rate,
          amt: v.amt,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Update failed");
      setCalcReport(json.calcReport || null);
      setStatus(`Saved ${filename} Row ${m.row} — output updated automatically.`);
      router.refresh();
    } catch (e) {
      setStatus("Error: " + e.message);
    } finally {
      setBusy(false);
    }
  }

  async function runEnhance({ customPrompt, fixCalculations = false } = {}) {
    setBusy(true);
    setStatus("");
    try {
      const res = await fetch("/api/panel/enhance-proposal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          instruction: customPrompt || instruction,
          pageSizePreference: pageSize,
          fixCalculations,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Enhancement failed");
      setCalcReport(json.calcReport || null);
      if (json.alreadyEnhanced) {
        setStatus("✓ This document is already enhanced — no changes detected (0 AI tokens used).");
      } else {
        setStatus(`Enhanced via ${json.aiProvider} (${json.changesCount} update${json.changesCount === 1 ? "" : "s"} applied).`);
      }
      router.refresh();
    } catch (e) {
      setStatus("Error: " + e.message);
    } finally {
      setBusy(false);
    }
  }

  function copyClientLink() {
    const url = `${window.location.origin}/p/${slug}`;
    navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div style={{ background: "#111", color: "#fff", padding: "12px 20px", borderBottom: "3px solid #2495D3", position: "sticky", top: 0, zIndex: 50 }}>
      <div className="wrap" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ background: pubStatus === "draft" ? "#9a5b00" : "#176335", color: "#fff", padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>
            {pubStatus === "draft" ? "DRAFT PREVIEW (NOT SENT)" : "PUBLISHED"}
          </span>
          <Link href="/panel" style={{ color: "#bfe2f7", fontSize: 13, textDecoration: "underline" }}>
            ← Back to ISW Panel
          </Link>
          <button
            type="button"
            disabled={publishing}
            onClick={publishToClient}
            style={{ background: "#16a34a", color: "#fff", border: "none", borderRadius: 6, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
          >
            {publishing ? "Publishing..." : pubStatus === "draft" ? `Publish & Mail Client${clientEmail ? ` (${clientEmail})` : ""}` : "Re-send Link to Client"}
          </button>
          {pubStatus === "published" && (
            <>
              <button
                type="button"
                onClick={copyClientLink}
                style={{ background: "#222", color: "#fff", border: "1px solid #444", borderRadius: 6, padding: "5px 10px", fontSize: 12, cursor: "pointer" }}
              >
                {copied ? "Copied Client Link ✓" : "Copy Client Link"}
              </button>
              <Link
                href={`/p/${slug}`}
                target="_blank"
                style={{ color: "#ddd", fontSize: 12, textDecoration: "underline" }}
              >
                Open Client POV ↗
              </Link>
            </>
          )}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", flex: "1 1 420px", justifyContent: "flex-end" }}>
          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="AI instruction (e.g. Fix grammar, make descriptions concise)"
            style={{ flex: "1 1 240px", maxWidth: 380, padding: "6px 10px", borderRadius: 6, border: "1px solid #444", background: "#1d1d1d", color: "#fff", fontSize: 13 }}
          />
          <select
            value={pageSize}
            onChange={(e) => setPageSize(e.target.value)}
            style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #444", background: "#1d1d1d", color: "#fff", fontSize: 12 }}
          >
            <option value="A4">PDF: A4 (Preferred)</option>
            <option value="A3">PDF: A3</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => runEnhance({ fixCalculations: true, customPrompt: "Check uploaded sheet vs output calculations and fix any mismatches." })}
            style={{ background: "#176335", color: "#fff", border: "none", borderRadius: 6, padding: "7px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
          >
            Check &amp; Fix Calculations
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runEnhance()}
            style={{ background: "#2495D3", color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            {busy ? "Enhancing..." : "Enhance Output with AI"}
          </button>
        </div>
      </div>
      {busy && (
        <div className="wrap" style={{ marginTop: 8 }}>
          <div style={{ fontSize: 12, color: "#9ad6f7" }}>Processing &amp; enhancing document with AI…</div>
          <div className="isw-progress" style={{ background: "#2b2b2b" }}><div className="isw-progress-bar" /></div>
        </div>
      )}
      {status && !busy && (
        <div className="wrap" style={{ marginTop: 8, fontSize: 12, color: "#9ad6f7", maxHeight: "65vh", overflowY: "auto", paddingRight: 4 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <span>{status}</span>
            <button
              type="button"
              onClick={() => {
                setStatus("");
                setCalcReport(null);
              }}
              style={{ background: "#2a2a2a", color: "#fff", border: "1px solid #555", borderRadius: 4, padding: "3px 10px", fontSize: 12, cursor: "pointer", flexShrink: 0 }}
            >
              Close ×
            </button>
          </div>
          {calcReport && (
            <div style={{ marginTop: 6, color: "#e5e5e5", display: "flex", flexDirection: "column", gap: 4 }}>
              {(calcReport.sheetAudits || []).map((sa) => (
                <div key={sa.label + sa.filename} style={{ background: "#1a1a1a", padding: "6px 10px", borderRadius: 6, border: "1px solid #333" }}>
                  <div>
                    <strong>{sa.label}</strong> ({sa.filename}): {sa.itemsCount} items · Sheet sum <strong>₹{Math.round(sa.itemsTotal).toLocaleString("en-IN")}</strong>
                    {sa.printedTotal != null && ` · Excel printed total ₹${Math.round(sa.printedTotal).toLocaleString("en-IN")}`}
                  </div>
                  {sa.mistakes?.length > 0 ? (
                    <ul style={{ margin: "6px 0 0", paddingLeft: 18, color: "#fde047", display: "flex", flexDirection: "column", gap: 6 }}>
                      {sa.mistakes.map((m, idx) => {
                        const key = `${sa.filename}:${m.row}`;
                        const ev = getEditVal(key, m);
                        const canEdit = m.qty !== undefined && m.rate !== undefined;
                        return (
                          <li key={idx}>
                            <div>{m.message}</div>
                            {canEdit && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4, alignItems: "center" }}>
                                <label style={{ fontSize: 11, color: "#ccc" }}>
                                  Qty:
                                  <input
                                    type="number"
                                    value={ev.qty}
                                    onChange={(e) => setEditField(key, m, "qty", e.target.value)}
                                    style={{ width: 70, marginLeft: 4, padding: "2px 6px", borderRadius: 4, border: "1px solid #555", background: "#111", color: "#fff", fontSize: 12 }}
                                  />
                                </label>
                                <label style={{ fontSize: 11, color: "#ccc" }}>
                                  Rate ₹:
                                  <input
                                    type="number"
                                    value={ev.rate}
                                    onChange={(e) => setEditField(key, m, "rate", e.target.value)}
                                    style={{ width: 85, marginLeft: 4, padding: "2px 6px", borderRadius: 4, border: "1px solid #555", background: "#111", color: "#fff", fontSize: 12 }}
                                  />
                                </label>
                                <label style={{ fontSize: 11, color: "#ccc" }}>
                                  Amount ₹:
                                  <input
                                    type="number"
                                    value={ev.amt}
                                    onChange={(e) => setEditField(key, m, "amt", e.target.value)}
                                    style={{ width: 95, marginLeft: 4, padding: "2px 6px", borderRadius: 4, border: "1px solid #555", background: "#111", color: "#fff", fontSize: 12 }}
                                  />
                                </label>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => saveExcelRow(sa.filename, m)}
                                  style={{ background: "#2495D3", color: "#fff", border: "none", borderRadius: 4, padding: "3px 9px", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
                                >
                                  Save &amp; Update Output
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div style={{ color: "#86efac" }}>No internal Excel calculation mistakes found ✓</div>
                  )}
                </div>
              ))}
              {calcReport.fixed?.length > 0 && (
                <div style={{ color: "#86efac" }}>Fixed: {calcReport.fixed.join(" | ")}</div>
              )}
              {calcReport.warnings?.length > 0 && (
                <div style={{ color: "#fde047" }}>Notes: {calcReport.warnings.join(" | ")}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
