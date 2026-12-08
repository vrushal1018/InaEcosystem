"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BrandSymbols } from "@/components/Brand";

export default function AdminConsole({ currentUser }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [empForm, setEmpForm] = useState({ uniqueId: "", name: "", email: "", mobile: "", role: "staff", active: true });
  const [saving, setSaving] = useState(false);
  const [dlData, setDlData] = useState(null);
  const [dlRemarks, setDlRemarks] = useState({});

  async function load() {
    try {
      const [res, dlRes] = await Promise.all([fetch("/api/admin/overview"), fetch("/api/admin/digilocker")]);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load admin overview");
      setData(json);
      if (dlRes.ok) setDlData(await dlRes.json());
    } catch (e) {
      setError(e.message);
    }
  }

  async function toggleRequiredDoc(docId) {
    if (!dlData) return;
    const cur = dlData.config.requiredDocs || [];
    const next = cur.includes(docId) ? cur.filter((x) => x !== docId) : [...cur, docId];
    const res = await fetch("/api/admin/digilocker", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "config", requiredDocs: next, minRequired: dlData.config.minRequired }),
    });
    if (res.ok) {
      const j = await res.json();
      setDlData((prev) => ({ ...prev, config: j.config }));
    }
  }

  async function updateMinRequired(minVal) {
    if (!dlData) return;
    const res = await fetch("/api/admin/digilocker", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "config", requiredDocs: dlData.config.requiredDocs, minRequired: Number(minVal) }),
    });
    if (res.ok) {
      const j = await res.json();
      setDlData((prev) => ({ ...prev, config: j.config }));
    }
  }

  async function handleDlDecision(submissionId, decision) {
    const res = await fetch("/api/admin/digilocker", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "decision", submissionId, decision, remarks: dlRemarks[submissionId] || "" }),
    });
    if (res.ok) await load();
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSaveEmp(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(empForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save employee");
      setEmpForm({ uniqueId: "", name: "", email: "", mobile: "", role: "staff", active: true });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRevoke(tokenId) {
    await fetch(`/api/admin/sessions?tokenId=${encodeURIComponent(tokenId)}`, { method: "DELETE" });
    await load();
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
            <strong>Admin &amp; Backend Security</strong>
            <span className="muted"> · {currentUser.name} ({currentUser.uniqueId})</span>
          </div>
        </div>
        <div className="isw-portal-actions">
          <Link className="btn" href="/panel">ISW Panel</Link>
          <button className="btn" type="button" onClick={handleLogout}>Sign Out</button>
        </div>
      </header>

      <div className="wrap" style={{ paddingTop: 28, paddingBottom: 60 }}>
        {error && <div className="isw-alert isw-alert-err" style={{ marginBottom: 20 }}>{error}</div>}
        {!data ? (
          <p className="muted">Loading admin &amp; security console...</p>
        ) : (
          <div className="isw-grid-2">
            <section className="isw-card">
              <h2 className="t3">Employees &amp; Roles</h2>
              <p className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
                Only active employees matching email, mobile, and unique ID can request 2FA login.
              </p>
              <div className="isw-table-scroll">
                <table className="isw-mini-table">
                  <thead>
                    <tr><th>Unique ID</th><th>Name</th><th>Email</th><th>Mobile</th><th>Role</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {data.employees.map((e) => (
                      <tr key={e.uniqueId}>
                        <td><code>{e.uniqueId}</code></td>
                        <td>{e.name}</td>
                        <td>{e.email}</td>
                        <td>{e.mobile}</td>
                        <td><span className="isw-pill">{e.role}</span></td>
                        <td>{e.active ? "Active" : "Disabled"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <form onSubmit={handleSaveEmp} className="isw-form-grid" style={{ marginTop: 18 }}>
                <input placeholder="Unique ID (e.g. ISW-EMP-002)" value={empForm.uniqueId} onChange={(e) => setEmpForm({ ...empForm, uniqueId: e.target.value })} required />
                <input placeholder="Full name" value={empForm.name} onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })} required />
                <input type="email" placeholder="Email address" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} required />
                <input placeholder="Mobile (+91...)" value={empForm.mobile} onChange={(e) => setEmpForm({ ...empForm, mobile: e.target.value })} required />
                <select value={empForm.role} onChange={(e) => setEmpForm({ ...empForm, role: e.target.value })}>
                  <option value="staff">staff</option>
                  <option value="admin">admin</option>
                </select>
                <button className="btn btn-primary" type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Add / Update Employee"}
                </button>
              </form>
            </section>

            <section className="isw-card">
              <h2 className="t3">Active ID Tokens (Database)</h2>
              <p className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
                Every 2FA-verified login generates a signed ID token saved in the database.
              </p>
              <div className="isw-table-scroll">
                <table className="isw-mini-table">
                  <thead>
                    <tr><th>Employee</th><th>Role</th><th>IP</th><th>Status</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {data.sessions.map((s) => (
                      <tr key={s.tokenId}>
                        <td><code>{s.uniqueId}</code><br /><span className="muted" style={{ fontSize: 11 }}>{s.tokenId.slice(0, 8)}…</span></td>
                        <td>{s.role}</td>
                        <td>{s.ip}</td>
                        <td>{s.revoked ? "Revoked" : Date.now() > s.expiresAt ? "Expired" : "Active"}</td>
                        <td>
                          {!s.revoked && Date.now() < s.expiresAt && (
                            <button className="btn" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => handleRevoke(s.tokenId)}>
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="isw-card">
              <h2 className="t3">Client Proposals &amp; Acceptances</h2>
              <div className="isw-table-scroll" style={{ marginTop: 12 }}>
                <table className="isw-mini-table">
                  <thead>
                    <tr><th>Ref</th><th>Client</th><th>Project</th><th>Link</th></tr>
                  </thead>
                  <tbody>
                    {data.proposals.map((p) => (
                      <tr key={p.slug}>
                        <td>
                          {p.ref} R{p.rev}
                          {p.pendingReworks > 0 && <span className="isw-pill" style={{ marginLeft: 6, background: "#fdeceb", color: "#9b1c1c" }}>{p.pendingReworks} Rework</span>}
                          {p.pendingReworks === 0 && p.reworkCount > 0 && <span className="isw-pill" style={{ marginLeft: 6 }}>{p.reworkCount} Revised</span>}
                        </td>
                        <td>{p.client}</td>
                        <td>{p.title}</td>
                        <td><Link href={`/p/${p.slug}`} target="_blank">Open client POV</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.acceptances.length > 0 && (
                <>
                  <h3 style={{ marginTop: 18, fontSize: 14, fontWeight: 600 }}>Recent Acceptances &amp; Client Choices</h3>
                  <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 10 }}>
                    {data.acceptances.slice(0, 8).map((a) => (
                      <details key={a.id} style={{ border: "1px solid #e7e2da", borderRadius: 8, padding: "8px 12px", fontSize: 13, background: "#faf8f5" }}>
                        <summary style={{ cursor: "pointer", fontWeight: 500 }}>
                          <strong>{a.acceptance?.name}</strong> ({a.ref} R{a.rev}) —{" "}
                          {a.totals?.works != null ? `₹${Math.round(a.totals.works).toLocaleString("en-IN")}` : ""} ·{" "}
                          <span className="muted">{a.receivedAt?.slice(0, 10)}</span>
                        </summary>
                        <pre style={{ marginTop: 8, whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 12, lineHeight: 1.5, color: "#333" }}>
                          {a.summary || "No selection summary recorded."}
                        </pre>
                      </details>
                    ))}
                  </div>
                </>
              )}
            </section>

            <section className="isw-card">
              <h2 className="t3">Backend Security Audit Log</h2>
              <div className="isw-table-scroll" style={{ marginTop: 12, maxHeight: 320 }}>
                <table className="isw-mini-table">
                  <thead>
                    <tr><th>Time</th><th>Actor</th><th>Action</th><th>Detail</th></tr>
                  </thead>
                  <tbody>
                    {data.auditLogs.slice(0, 30).map((l) => (
                      <tr key={l.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{l.ts.slice(11, 19)}</td>
                        <td><code>{l.actor}</code></td>
                        <td><strong>{l.action}</strong></td>
                        <td>{l.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {dlData && (
              <section className="isw-card" style={{ gridColumn: "1 / -1" }}>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <div>
                    <h2 className="t3">DigiLocker Verification Dashboard (2-of-3 Rule)</h2>
                    <p className="muted" style={{ fontSize: 13 }}>
                      Configure required DigiLocker documents and review client submissions (gallery uploads disabled).
                    </p>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", background: "#faf8f5", padding: "8px 12px", borderRadius: 8, border: "1px solid #e7e2da" }}>
                    {(dlData.availableDocs || []).map((doc) => (
                      <label key={doc.id} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13 }}>
                        <input
                          type="checkbox"
                          checked={(dlData.config.requiredDocs || []).includes(doc.id)}
                          onChange={() => toggleRequiredDoc(doc.id)}
                        />
                        {doc.label}
                      </label>
                    ))}
                    <label style={{ fontSize: 13, marginLeft: 8 }}>
                      Min required:
                      <select
                        value={dlData.config.minRequired}
                        onChange={(e) => updateMinRequired(e.target.value)}
                        style={{ marginLeft: 6, padding: "4px 8px" }}
                      >
                        <option value={1}>1</option>
                        <option value={2}>2 (Recommended)</option>
                        <option value={3}>3</option>
                      </select>
                    </label>
                  </div>
                </div>

                {dlData.submissions?.length > 0 ? (
                  <div className="isw-table-scroll" style={{ marginTop: 14 }}>
                    <table className="isw-mini-table">
                      <thead>
                        <tr><th>Submission</th><th>Client / Proposal</th><th>Shared Documents</th><th>Status</th><th>Admin Decision</th></tr>
                      </thead>
                      <tbody>
                        {dlData.submissions.map((s) => (
                          <tr key={s.id}>
                            <td><code>{s.id}</code><br /><span className="muted" style={{ fontSize: 11 }}>{s.mode}</span></td>
                            <td><strong>{s.holderName}</strong><br /><span className="muted" style={{ fontSize: 11 }}>/p/{s.slug}</span></td>
                            <td>{(s.documents || []).map((d) => d.label).join(", ")}</td>
                            <td>
                              <span className="isw-pill" style={{
                                background: s.adminDecision === "verified" ? "#eaf7ef" : s.adminDecision === "rejected" ? "#fdeceb" : "#fff8dc",
                                color: s.adminDecision === "verified" ? "#176335" : s.adminDecision === "rejected" ? "#9b1c1c" : "#9a5b00",
                              }}>
                                {s.adminDecision || "pending"}
                              </span>
                              {s.adminRemarks && <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{s.adminRemarks}</div>}
                            </td>
                            <td>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                                <input
                                  placeholder="Remarks (optional)"
                                  value={dlRemarks[s.id] || ""}
                                  onChange={(e) => setDlRemarks((prev) => ({ ...prev, [s.id]: e.target.value }))}
                                  style={{ padding: "4px 8px", fontSize: 12, borderRadius: 4, border: "1px solid #ccc", width: 140 }}
                                />
                                <button type="button" className="btn" style={{ padding: "4px 8px", fontSize: 11, background: "#eaf7ef", borderColor: "#176335", color: "#176335" }} onClick={() => handleDlDecision(s.id, "verified")}>
                                  Approve
                                </button>
                                <button type="button" className="btn" style={{ padding: "4px 8px", fontSize: 11, background: "#fdeceb", borderColor: "#9b1c1c", color: "#9b1c1c" }} onClick={() => handleDlDecision(s.id, "rejected")}>
                                  Reject
                                </button>
                                <button type="button" className="btn" style={{ padding: "4px 8px", fontSize: 11 }} onClick={() => handleDlDecision(s.id, "request_more")}>
                                  Request More
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>No DigiLocker submissions yet.</p>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
