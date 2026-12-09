"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

function SandboxConsentInner() {
  const sp = useSearchParams();
  const state = sp.get("state") || "";
  const slug = sp.get("slug") || "";
  const [holderName, setHolderName] = useState(sp.get("name") || "");
  const [cfg, setCfg] = useState({ requiredDocs: ["aadhaar", "pan", "esign"], minRequired: 2, availableDocs: [] });
  const [selected, setSelected] = useState(["aadhaar", "pan"]);
  const [aadhaarLast4, setAadhaarLast4] = useState("4829");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/digilocker/config")
      .then((r) => r.json())
      .then((j) => {
        setCfg(j);
        if (Array.isArray(j.requiredDocs)) setSelected(j.requiredDocs.slice(0, j.minRequired || 2));
      })
      .catch(() => { });
  }, []);

  const toggleDoc = (id) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  function handleAuthorize(e) {
    e.preventDefault();
    setBusy(true);
    const payload = {
      sandbox: true,
      holderName: holderName.trim() || "Verified User",
      docs: selected,
      aadhaarLast4,
    };
    const code = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    window.location.href = `/api/digilocker/callback?state=${encodeURIComponent(state)}&code=${encodeURIComponent(code)}`;
  }

  return (
    <main style={{ minHeight: "100vh", background: "#f1f5f9", display: "grid", placeItems: "center", padding: 20 }}>
      <div style={{ width: "100%", maxWidth: 480, background: "#fff", borderRadius: 14, border: "1px solid #cbd5e1", overflow: "hidden", boxShadow: "0 12px 32px rgba(15,23,42,.08)" }}>
        <div style={{ background: "#0f2d5e", color: "#fff", padding: "18px 22px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, letterSpacing: 1.2, opacity: 0.8 }}>MERIPEHCHAAN · DIGILOCKER CONSENT</div>
            <div style={{ fontSize: 19, fontWeight: 700, marginTop: 2 }}>DigiLocker Document Sharing</div>
          </div>
          <span style={{ background: "#1d4ed8", padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600 }}>SANDBOX</span>
        </div>

        <form onSubmit={handleAuthorize} style={{ padding: 22, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 8, padding: "10px 12px", fontSize: 13, color: "#1e3a8a" }}>
            <strong>Ina SpaceWorks</strong> requests at least <strong>{cfg.minRequired} of {cfg.requiredDocs.length}</strong> verified documents from your DigiLocker to complete proposal acceptance.
          </div>

          <label style={{ fontSize: 13, fontWeight: 600, display: "flex", flexDirection: "column", gap: 5 }}>
            Full Name (as in DigiLocker)
            <input
              required
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="Enter your name"
              style={{ padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14 }}
            />
          </label>

          <label style={{ fontSize: 13, fontWeight: 600, display: "flex", flexDirection: "column", gap: 5 }}>
            Aadhaar / DigiLocker PIN (last 4 digits for sandbox auth)
            <input
              maxLength={4}
              value={aadhaarLast4}
              onChange={(e) => setAadhaarLast4(e.target.value.replace(/\D/g, ""))}
              style={{ padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14 }}
            />
          </label>

          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Select Available DigiLocker Documents to Share:</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {(cfg.availableDocs?.length ? cfg.availableDocs : [
                { id: "aadhaar", label: "Aadhaar", issuer: "UIDAI" },
                { id: "pan", label: "PAN", issuer: "Income Tax Department" },
                { id: "esign", label: "Digital Signature", issuer: "eSign / DigiLocker" },
              ]).filter((d) => cfg.requiredDocs.includes(d.id)).map((doc) => (
                <label
                  key={doc.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: selected.includes(doc.id) ? "1.5px solid #2563eb" : "1px solid #e2e8f0",
                    background: selected.includes(doc.id) ? "#f0f7ff" : "#fff",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <input type="checkbox" checked={selected.includes(doc.id)} onChange={() => toggleDoc(doc.id)} />
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{doc.label}</div>
                      <div style={{ fontSize: 11.5, color: "#64748b" }}>Issuer: {doc.issuer}</div>
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: "#15803d", fontWeight: 600 }}>Issued ✓</span>
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
            <button
              type="submit"
              disabled={busy}
              style={{ flex: 1, background: "#16a34a", color: "#fff", border: "none", borderRadius: 8, padding: "11px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
            >
              {busy ? "Authorizing..." : `Allow & Share (${selected.length} Selected)`}
            </button>
            <a
              href={`/p/${slug}#accept`}
              style={{ padding: "11px 16px", borderRadius: 8, border: "1px solid #cbd5e1", textDecoration: "none", color: "#334155", fontSize: 14 }}
            >
              Cancel
            </a>
          </div>
        </form>
      </div>
    </main>
  );
}

export default function DigiLockerSandboxPage() {
  return (
    <Suspense fallback={<div style={{ padding: 40, textAlign: "center" }}>Loading DigiLocker…</div>}>
      <SandboxConsentInner />
    </Suspense>
  );
}
