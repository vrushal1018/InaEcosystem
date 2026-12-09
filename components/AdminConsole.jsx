"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BrandSymbols } from "@/components/Brand";

export default function AdminConsole({ currentUser }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [empForm, setEmpForm] = useState({ uniqueId: "", name: "", email: "", mobile: "", role: "staff", active: true });
  const [saving, setSaving] = useState(false);
  const [evidenceData, setEvidenceData] = useState(null);

  async function load() {
    try {
      const [res, evRes] = await Promise.all([fetch("/api/admin/overview"), fetch("/api/admin/evidence")]);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load admin overview");
      setData(json);
      if (evRes.ok) setEvidenceData(await evRes.json());
    } catch (e) {
      setError(e.message);
    }
  }

  async function downloadCertPdf(cert) {
    const { makeEvidenceCertificatePDF } = await import("@/lib/certificatePdf");
    const blob = await makeEvidenceCertificatePDF({ certificate: cert });
    const u = URL.createObjectURL(blob);
    const l = document.createElement("a");
    l.href = u;
    l.download = `ISW_Acceptance_Certificate_${cert.transactionId}.pdf`;
    document.body.appendChild(l);
    l.click();
    l.remove();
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

            {evidenceData && (
              <section className="isw-card" style={{ gridColumn: "1 / -1" }}>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                  <div>
                    <h2 className="t3">Tamper-Evident Acceptance Certificates &amp; Audit Chains</h2>
                    <p className="muted" style={{ fontSize: 13 }}>
                      Append-only SHA-256 hash-chained records. Read-only for administrators — editing or deleting acceptance records is blocked and logged.
                    </p>
                  </div>
                </div>

                {evidenceData.certificates?.length > 0 ? (
                  <div className="isw-table-scroll" style={{ marginTop: 14 }}>
                    <table className="isw-mini-table">
                      <thead>
                        <tr>
                          <th>Transaction ID</th>
                          <th>Signatory &amp; Company</th>
                          <th>Verified Contacts (OTP)</th>
                          <th>Proposal &amp; SHA-256</th>
                          <th>Chain Integrity</th>
                          <th>Certificate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {evidenceData.certificates.map((cert) => {
                          const v = evidenceData.chainVerifications?.[cert.proposalSlug];
                          const intact = v ? v.valid : cert.chainValid !== false;
                          return (
                            <tr key={cert.transactionId}>
                              <td>
                                <code>{cert.transactionId}</code>
                                <br />
                                <span className="muted" style={{ fontSize: 11 }}>{cert.serverTimestampIst}</span>
                              </td>
                              <td>
                                <strong>{cert.clientFullName}</strong>
                                <br />
                                <span className="muted" style={{ fontSize: 11 }}>{cert.designation} · {cert.company}</span>
                              </td>
                              <td style={{ fontSize: 12 }}>
                                <div>{cert.verifiedEmail} (<code>{cert.emailOtpRecord?.otpRecordId}</code>)</div>
                                <div>{cert.verifiedMobile} (<code>{cert.mobileOtpRecord?.otpRecordId}</code>)</div>
                              </td>
                              <td style={{ fontSize: 12 }}>
                                <div><strong>{cert.proposalRef} R{cert.proposalVersion}</strong></div>
                                <code style={{ fontSize: 11 }}>{String(cert.proposalSha256 || "").slice(0, 18)}…</code>
                              </td>
                              <td>
                                <span
                                  className="isw-pill"
                                  style={{
                                    background: intact ? "#eaf7ef" : "#fdeceb",
                                    color: intact ? "#176335" : "#9b1c1c",
                                  }}
                                >
                                  {intact ? `INTACT (${v?.totalEvents ?? cert.auditTrail?.length ?? 0} events)` : `BROKEN @ #${v?.brokenAtSeq}`}
                                </span>
                                <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                                  IP: {cert.ipAddress}{cert.approxLocation ? ` · ${cert.approxLocation}` : ""}
                                </div>
                                {cert.deviceName && (
                                  <div className="muted" style={{ fontSize: 11 }}>
                                    Device: {cert.deviceName} ({cert.deviceOs || ""})
                                  </div>
                                )}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn"
                                  style={{ padding: "5px 10px", fontSize: 12 }}
                                  onClick={() => downloadCertPdf(cert)}
                                >
                                  Download PDF
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>No acceptance evidence certificates recorded yet.</p>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
