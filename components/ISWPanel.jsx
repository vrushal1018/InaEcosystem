"use client";
import { useState } from "react";
import Link from "next/link";
import { BrandSymbols } from "@/components/Brand";

function OutlookLogo({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="9" y="4" width="12" height="16" rx="2" fill="#106EBE" />
      <path d="M9 7l6 4.5L21 7" fill="none" stroke="#fff" strokeWidth="1.4" />
      <rect x="2" y="6" width="11" height="12" rx="2" fill="#0078D4" />
      <circle cx="7.5" cy="12" r="2.8" fill="none" stroke="#fff" strokeWidth="1.6" />
    </svg>
  );
}

async function safeJson(res, fallbackMsg) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    throw new Error(`${fallbackMsg} (HTTP ${res.status})`);
  }
}

export default function ISWPanel({ user, existingProposals, integrations = {} }) {
  const [batchId, setBatchId] = useState("");
  const [files, setFiles] = useState([]);
  const [dragZone, setDragZone] = useState("");
  const [uploading, setUploading] = useState(false);

  const [meta, setMeta] = useState({
    clientName: "",
    clientEmail: "",
    clientMobile: "",
    projectTitle: "",
    site: "",
    carpetArea: "",
    contractValue: "",
    fee: "100000",
    briefNote: "",
  });

  const [enhancing, setEnhancing] = useState(false);
  const [enhanced, setEnhanced] = useState(null);
  const [pageSize, setPageSize] = useState("A4");

  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(null);
  const [notifyClient, setNotifyClient] = useState(true);

  const [mailStatus, setMailStatus] = useState("");
  const [error, setError] = useState("");

  async function uploadFiles(fileList, targetMode = "auto") {
    if (!fileList?.length) return;
    setError("");
    setUploading(true);
    try {
      const incoming = Array.from(fileList);
      const fd = new FormData();
      if (batchId) fd.append("batchId", batchId);

      const expandedMeta = incoming.map((f) => {
        const isImg = f.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(f.name);
        fd.append("files", f);
        const cleanDesc = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
        if (targetMode === "2d") {
          return { category: "2d-drawing", room: cleanDesc, description: cleanDesc, previewUrl: isImg ? URL.createObjectURL(f) : "" };
        }
        if (targetMode === "3d" || isImg) {
          return { category: "3d-view", room: "", angle: "", description: cleanDesc, previewUrl: isImg ? URL.createObjectURL(f) : "" };
        }
        return null;
      });

      const res = await fetch("/api/panel/upload", { method: "POST", body: fd });
      const json = await safeJson(res, "Upload failed");
      if (!res.ok) throw new Error(json.error || "Upload failed");

      const taggedFiles = json.files.map((f, idx) => {
        const em = expandedMeta[idx];
        if (em) {
          return { ...f, category: em.category, room: em.room, angle: em.angle || "", description: em.description, previewUrl: em.previewUrl || "" };
        }
        if (f.docType !== "excel") return f;
        const alreadyHasPrimary = files.some((x) => x.docType === "excel" && x.excelRole === "primary") || idx > 0;
        return {
          ...f,
          excelRole: alreadyHasPrimary ? "vendor" : "primary",
          vendorName: alreadyHasPrimary ? f.originalName.replace(/\.[^.]+$/, "") : "ISW estimate",
        };
      });

      const nextFiles = [...files, ...taggedFiles];
      setBatchId(json.batchId);
      setFiles(nextFiles);

      // Auto-run Data Enhancer immediately when an Excel BOQ is uploaded
      const primaryExcel = nextFiles.find((f) => f.docType === "excel" && f.excelRole !== "vendor") || nextFiles.find((f) => f.docType === "excel");
      const vendorExcels = nextFiles.filter((f) => f.docType === "excel" && f.id !== primaryExcel?.id).map((f) => ({ filename: f.name, name: f.vendorName || f.originalName }));
      if (primaryExcel) {
        await runEnhancerWith(json.batchId, primaryExcel.name, vendorExcels, nextFiles.filter((f) => f.docType === "image"));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  function updateFilePatch(id, patch) {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  function updateFileDesc(id, description) {
    updateFilePatch(id, { description });
  }

  function removeFile(id) {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  }

  async function runEnhancerWith(bId, excelFilename, vendorExcels, imageFiles) {
    setEnhancing(true);
    try {
      const res = await fetch("/api/panel/enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: bId,
          excelFilename,
          vendorExcels,
          images: imageFiles,
          meta,
        }),
      });
      const json = await safeJson(res, "Enhancement failed");
      if (!res.ok) throw new Error(json.error || "Enhancement failed");
      setEnhanced(json);
      setPageSize(json.preferredPageSize || "A4");
      const hasFeeSection = Object.values(json.sections || {}).some((s) => /professional\s*fee|consultancy/i.test(String(s)));
      setMeta((m) => ({
        ...m,
        clientName: m.clientName || json.meta?.clientName || "",
        site: m.site || json.meta?.site || "",
        contractValue: m.contractValue || (json.totalRecommended ? String(Math.round(json.totalRecommended)) : ""),
        fee: hasFeeSection && m.fee === "100000" ? "0" : m.fee,
      }));
    } catch (e) {
      setError(e.message);
    } finally {
      setEnhancing(false);
    }
  }

  async function runEnhancer() {
    setError("");
    const primaryExcel = files.find((f) => f.docType === "excel" && f.excelRole !== "vendor") || files.find((f) => f.docType === "excel");
    const vendorExcels = files.filter((f) => f.docType === "excel" && f.id !== primaryExcel?.id).map((f) => ({ filename: f.name, name: f.vendorName || f.originalName }));
    const imageFiles = files.filter((f) => f.docType === "image");
    await runEnhancerWith(batchId, primaryExcel?.name || null, vendorExcels, imageFiles);
  }

  async function handlePublish(e, mode = "draft") {
    if (e?.preventDefault) e.preventDefault();
    setError("");
    setPublishing(true);
    try {
      const primaryExcel = files.find((f) => f.docType === "excel" && f.excelRole !== "vendor") || files.find((f) => f.docType === "excel");
      const res = await fetch("/api/panel/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          batchId,
          files,
          ...meta,
          primaryLabel: primaryExcel?.vendorName || "ISW estimate",
          sections: enhanced?.sections || { A: "General Works" },
          lines: enhanced?.lines || [],
          vendors: enhanced?.vendors || [],
          pageSizePreference: pageSize,
          notifyClient,
        }),
      });
      const json = await safeJson(res, "Publish failed");
      if (!res.ok) throw new Error(json.error || "Publish failed");
      setPublished(json);
    } catch (e) {
      setError(e.message);
    } finally {
      setPublishing(false);
    }
  }

  async function handle365Mail(mode) {
    setMailStatus("");
    const url = published ? `${window.location.origin}${published.clientUrl}` : "";
    const subject = `Ina SpaceWorks Proposal · ${meta.projectTitle || "Project"}`;
    const text = `Dear ${meta.clientName || "Client"},\n\nPlease find your interactive ISW proposal here:\n${url || "(Publish proposal to generate link)"}\n\nRegards,\n${user.name}\nIna SpaceWorks`;

    if (mode === "mailto") {
      window.location.href = `mailto:${encodeURIComponent(meta.clientEmail || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
      return;
    }

    if (mode === "eml") {
      const res = await fetch("/api/panel/mail-365", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "eml", to: meta.clientEmail, subject, text }),
      });
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "ISW_Proposal_365_Draft.eml";
      a.click();
      setMailStatus("Downloaded .eml draft — double-click to open in Outlook / 365 Mail on your device.");
      return;
    }

    const res = await fetch("/api/panel/mail-365", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "send", to: meta.clientEmail, subject, text }),
    });
    const json = await res.json();
    setMailStatus(json.ok ? "Email sent via Microsoft 365 SMTP." : `365 SMTP: ${json.reason || json.status}`);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <main className="isw-portal-shell">
      <BrandSymbols />
      <header className="isw-portal-bar">
        <div className="isw-portal-brand">
          <svg width="28" height="28" viewBox="0 0 36 36" aria-hidden="true">
            <use href="#ina-i" />
          </svg>
          <div>
            <strong>ISW Panel</strong>
            <span className="muted"> · {user.name} ({user.uniqueId})</span>
          </div>
        </div>
        <div className="isw-portal-actions">
          <span className="isw-pill" style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#e8f4fd", color: "#0b4f7a", padding: "5px 10px" }}>
            <OutlookLogo size={16} />
            {(integrations.outlookGraph || integrations.outlookSmtp) ? "Outlook 365 Connected" : "Outlook (Own Device)"}
          </span>
          {integrations.gmailSmtp && (
            <span className="isw-pill" style={{ background: "#eaf7ef", color: "#176335", padding: "5px 10px" }}>
              Gmail SMTP Connected
            </span>
          )}
          {user.role === "admin" && <Link className="btn" href="/admin">Admin &amp; Security</Link>}
          <button className="btn" type="button" onClick={handleLogout}>Sign Out</button>
        </div>
      </header>

      <div className="wrap" style={{ paddingTop: 28, paddingBottom: 64 }}>
        {error && <div className="isw-alert isw-alert-err" style={{ marginBottom: 18 }}>{error}</div>}

        <div className="isw-grid-2">
          {/* LEFT: Pick and drop document + Media Picker */}
          <section className="isw-card">
            <div>
              <p className="eyebrow">Step 1 · Media Picker</p>
              <h2 className="t3" style={{ marginTop: 4 }}>Pick &amp; Drop Documents</h2>
            </div>
            <p className="muted" style={{ fontSize: 13, margin: "8px 0 14px" }}>
              Drop Excel BOQs (Primary + Vendor comparisons), 2D drawings/plans, and 3D view images separately.
            </p>

            <label
              className={`isw-dropzone ${dragZone === "auto" ? "over" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragZone("auto"); }}
              onDragLeave={() => setDragZone("")}
              onDrop={(e) => {
                e.preventDefault();
                setDragZone("");
                uploadFiles(e.dataTransfer.files, "auto");
              }}
            >
              <input
                type="file"
                multiple
                accept=".xlsx,.xls,.csv,.pdf,.doc,.docx,image/*"
                style={{ display: "none" }}
                onChange={(e) => uploadFiles(e.target.files, "auto")}
              />
              <strong>{uploading ? "Uploading..." : "BOQ Excel & General Documents"}</strong>
              <span className="muted" style={{ fontSize: 12 }}>Drop Primary Excel, Vendor comparison sheets (.xlsx/.csv), or PDFs</span>
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
              <label
                className={`isw-dropzone ${dragZone === "2d" ? "over" : ""}`}
                style={{ padding: "18px 12px" }}
                onDragOver={(e) => { e.preventDefault(); setDragZone("2d"); }}
                onDragLeave={() => setDragZone("")}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragZone("");
                  uploadFiles(e.dataTransfer.files, "2d");
                }}
              >
                <input
                  type="file"
                  multiple
                  accept="image/*,.pdf"
                  style={{ display: "none" }}
                  onChange={(e) => uploadFiles(e.target.files, "2d")}
                />
                <strong style={{ fontSize: 13 }}>2D Drawings / Floor Plan</strong>
                <span className="muted" style={{ fontSize: 11 }}>Upload 2D plan images or PDFs</span>
              </label>

              <label
                className={`isw-dropzone ${dragZone === "3d" ? "over" : ""}`}
                style={{ padding: "18px 12px" }}
                onDragOver={(e) => { e.preventDefault(); setDragZone("3d"); }}
                onDragLeave={() => setDragZone("")}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragZone("");
                  uploadFiles(e.dataTransfer.files, "3d");
                }}
              >
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={(e) => uploadFiles(e.target.files, "3d")}
                />
                <strong style={{ fontSize: 13 }}>3D Views / Renders</strong>
                <span className="muted" style={{ fontSize: 11 }}>Upload 3D view images directly</span>
              </label>
            </div>

            {files.length > 0 && (
              <div className="isw-file-list">
                {files.map((f) => (
                  <div key={f.id} className="isw-file-row">
                    <div className="isw-file-head">
                      {f.previewUrl && (
                        <img
                          src={f.previewUrl}
                          alt={f.description || f.originalName}
                          style={{ width: 56, height: 42, objectFit: "cover", borderRadius: 6, border: "1px solid #ddd", flexShrink: 0 }}
                        />
                      )}
                      <span className={`isw-pill isw-pill-${f.docType}`}>{f.docType.toUpperCase()}</span>
                      <strong style={{ fontSize: 13 }}>{f.originalName}</strong>
                      <span className="muted" style={{ fontSize: 11 }}>{Math.round(f.size / 1024)} KB</span>
                      <button type="button" className="isw-x-btn" onClick={() => removeFile(f.id)} title="Remove">×</button>
                    </div>
                    {(f.docType === "image" || f.docType === "pdf") && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8, alignItems: "center" }}>
                        {f.docType === "image" && (
                          <>
                            <select
                              className="isw-desc-input"
                              style={{ marginTop: 0, width: "auto" }}
                              value={f.category || "3d-view"}
                              onChange={(e) => updateFilePatch(f.id, { category: e.target.value })}
                            >
                              <option value="2d-drawing">2D Drawing</option>
                              <option value="3d-view">3D View</option>
                            </select>
                            <input
                              className="isw-desc-input"
                              style={{ marginTop: 0, width: 130 }}
                              placeholder="Room (e.g. Living)"
                              value={f.room || ""}
                              onChange={(e) => updateFilePatch(f.id, { room: e.target.value })}
                            />
                            {f.category !== "2d-drawing" && (
                              <select
                                className="isw-desc-input"
                                style={{ marginTop: 0, width: "auto" }}
                                value={f.angle || "Inside room"}
                                onChange={(e) => updateFilePatch(f.id, { angle: e.target.value })}
                              >
                                <option value="Overview">Overview</option>
                                <option value="Inside room">Inside room</option>
                                <option value="From door to room">From door to room</option>
                                <option value="Towards window">Towards window</option>
                                <option value="Towards TV / feature wall">Towards TV / feature wall</option>
                                <option value="Wardrobe & entry">Wardrobe &amp; entry</option>
                              </select>
                            )}
                          </>
                        )}
                        <input
                          className="isw-desc-input"
                          style={{ marginTop: 0, flex: "1 1 180px" }}
                          placeholder={f.docType === "image" ? "Image description (e.g. Living room 3D view)" : "Drawing title"}
                          value={f.description}
                          onChange={(e) => updateFileDesc(f.id, e.target.value)}
                        />
                      </div>
                    )}
                    {f.docType === "excel" && (
                      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                        <select
                          className="isw-desc-input"
                          style={{ marginTop: 0, width: "auto" }}
                          value={f.excelRole || "primary"}
                          onChange={(e) => updateFilePatch(f.id, { excelRole: e.target.value })}
                        >
                          <option value="primary">Primary Sheet (My Estimate)</option>
                          <option value="vendor">Vendor Comparison Sheet</option>
                        </select>
                        <input
                          className="isw-desc-input"
                          style={{ marginTop: 0 }}
                          placeholder={f.excelRole === "vendor" ? "Vendor name (e.g. Tanishka)" : "Column label (e.g. ISW estimate)"}
                          value={f.vendorName || ""}
                          onChange={(e) => updateFilePatch(f.id, { vendorName: e.target.value })}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <p className="eyebrow" style={{ marginBottom: 0 }}>Own Device 365 Mail Integration</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#0b4f7a", background: "#e8f4fd", padding: "4px 10px", borderRadius: 999 }}>
                    <OutlookLogo size={16} />
                    {(integrations.outlookGraph || integrations.outlookSmtp)
                      ? `Outlook 365 Integrated (${integrations.mailSender || "365"})`
                      : "Outlook (Own Device Ready)"}
                  </span>
                  {integrations.gmailSmtp && (
                    <span style={{ fontSize: 12, fontWeight: 600, color: "#176335", background: "#eaf7ef", padding: "4px 10px", borderRadius: 999 }}>
                      Gmail SMTP ({integrations.mailSender})
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                <button type="button" className="btn" onClick={() => handle365Mail("mailto")} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <OutlookLogo size={16} /> Open Outlook / Mail App
                </button>
                <button type="button" className="btn" onClick={() => handle365Mail("eml")} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <OutlookLogo size={16} /> Download .eml (365 Draft)
                </button>
                <button type="button" className="btn" onClick={() => handle365Mail("send")}>
                  Send via {integrations.outlookGraph ? "Outlook 365" : "Configured SMTP"}
                </button>
              </div>
              {mailStatus && <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>{mailStatus}</p>}
            </div>
          </section>

          {/* RIGHT: Project Details + AI Data Enhancer + Publish */}
          <section className="isw-card">
            <p className="eyebrow">Step 2 · Project &amp; Client Details</p>
            <h2 className="t3" style={{ marginTop: 4, marginBottom: 14 }}>Proposal Metadata</h2>

            <form onSubmit={handlePublish} className="isw-form-grid">
              <input placeholder="Client name *" required value={meta.clientName} onChange={(e) => setMeta({ ...meta, clientName: e.target.value })} />
              <input placeholder="Project title (e.g. 1402 Horizon) *" required value={meta.projectTitle} onChange={(e) => setMeta({ ...meta, projectTitle: e.target.value })} />
              <input type="email" placeholder="Client email (for 365 mail)" value={meta.clientEmail} onChange={(e) => setMeta({ ...meta, clientEmail: e.target.value })} />
              <input placeholder="Client WhatsApp (+91...)" value={meta.clientMobile} onChange={(e) => setMeta({ ...meta, clientMobile: e.target.value })} />
              <input placeholder="Site location" value={meta.site} onChange={(e) => setMeta({ ...meta, site: e.target.value })} />
              <input placeholder="Carpet area (e.g. 1,150 sq.ft)" value={meta.carpetArea} onChange={(e) => setMeta({ ...meta, carpetArea: e.target.value })} />
              <input type="number" placeholder="Contract value cap (₹)" value={meta.contractValue} onChange={(e) => setMeta({ ...meta, contractValue: e.target.value })} />
              <input type="number" placeholder="ISW Consultancy fee (₹)" value={meta.fee} onChange={(e) => setMeta({ ...meta, fee: e.target.value })} />

              <div style={{ gridColumn: "1 / -1", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 4 }}>
                <button type="button" className="btn btn-primary" onClick={runEnhancer} disabled={enhancing}>
                  {enhancing ? "Running AI Data Enhancer..." : "Run AI Data Enhancer"}
                </button>
                <label style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
                  PDF Format:
                  <select value={pageSize} onChange={(e) => setPageSize(e.target.value)} style={{ padding: "6px 10px" }}>
                    <option value="A4">A4 (Preferred)</option>
                    <option value="A3">A3 (Wide data)</option>
                  </select>
                </label>
              </div>

              {enhancing && (
                <div className="isw-enhancer-box" style={{ gridColumn: "1 / -1" }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Enhancing document &amp; checking BOQ data with AI…</div>
                  <div className="isw-progress"><div className="isw-progress-bar" /></div>
                </div>
              )}

              {enhanced && !enhancing && (
                <div className="isw-enhancer-box" style={{ gridColumn: "1 / -1" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    <strong>Data Enhancer Output ({enhanced.aiProvider})</strong>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      {enhanced.alreadyEnhanced && (
                        <span className="isw-pill" style={{ background: "#eaf7ef", color: "#176335" }}>
                          Already Enhanced ✓ (0 AI tokens used)
                        </span>
                      )}
                      <span className="isw-pill">{enhanced.lines.length} BOQ lines · Recommended: {enhanced.recommendedPageSize}</span>
                    </div>
                  </div>
                  {enhanced.alreadyEnhanced && (
                    <p style={{ fontSize: 12, color: "#176335", marginTop: 4, marginBottom: 0 }}>
                      {enhanced.message || "This sheet is already enhanced (no changes detected). Update the sheet to re-run AI."}
                    </p>
                  )}
                  <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Estimated total: ₹{Math.round(enhanced.totalRecommended).toLocaleString("en-IN")} across {Object.keys(enhanced.sections).length} section(s).
                  </p>
                  {enhanced.issues.length > 0 && (
                    <ul className="isw-issue-list">
                      {enhanced.issues.slice(0, 8).map((iss, idx) => (
                        <li key={idx} className={`iss-${iss.level}`}>
                          <strong>[{iss.level}]</strong> {iss.field}: {iss.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <label style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={notifyClient} onChange={(e) => setNotifyClient(e.target.checked)} />
                Send proposal link in Mail &amp; alert on WhatsApp on publish
              </label>

              <button className="btn btn-primary" type="submit" disabled={publishing} style={{ gridColumn: "1 / -1" }}>
                {publishing ? "Generating Preview..." : "Preview Output (Check & Edit Before Publishing)"}
              </button>
            </form>

            {published && (
              <div className="isw-alert isw-alert-ok" style={{ marginTop: 16 }}>
                <strong>{published.status === "draft" ? "Draft Preview Ready (Not mailed yet):" : "Published & Sent to Client:"}</strong>{" "}
                <Link href={`${published.previewUrl || published.clientUrl + "?preview=1"}`} className="btn btn-primary" style={{ padding: "4px 10px", fontSize: 12, marginRight: 8 }}>
                  Open Preview, Check &amp; Publish
                </Link>
                {published.status === "published" && (
                  <Link href={published.clientUrl} target="_blank" style={{ textDecoration: "underline" }}>
                    Client Link ({published.clientUrl})
                  </Link>
                )}
                <div style={{ fontSize: 12, marginTop: 4 }}>
                  {published.status === "draft"
                    ? "Review calculations, edit Excel rows or enhance with AI in Preview, then click Publish & Mail Client."
                    : `Mail: ${published.mailStatus} · WhatsApp alert: ${published.whatsappStatus}`}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Existing proposals */}
        <section className="isw-card" style={{ marginTop: 24 }}>
          <h2 className="t3">Published Client Proposals</h2>
          <div className="isw-table-scroll" style={{ marginTop: 12 }}>
            <table className="isw-mini-table">
              <thead>
                <tr><th>Ref</th><th>Client</th><th>Project</th><th>Client Link (Main User Shared POV)</th></tr>
              </thead>
              <tbody>
                {existingProposals.map((p) => (
                  <tr key={p.slug}>
                    <td>
                      {p.ref} R{p.rev}
                      {p.pendingReworks > 0 && (
                        <span className="isw-pill" style={{ marginLeft: 6, background: "#fdeceb", color: "#9b1c1c" }}>
                          {p.pendingReworks} Rework
                        </span>
                      )}
                      {p.pendingReworks === 0 && p.totalReworks > 0 && (
                        <span className="isw-pill" style={{ marginLeft: 6 }}>
                          {p.totalReworks} Revised
                        </span>
                      )}
                    </td>
                    <td>{p.client}</td>
                    <td>{p.title}</td>
                    <td>
                      <Link href={`/p/${p.slug}?preview=1`} style={{ marginRight: 12, fontWeight: 600 }}>Preview &amp; AI Enhance</Link>
                      <Link href={`/p/${p.slug}`} target="_blank">Client Link</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
