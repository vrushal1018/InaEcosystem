"use client";
import { useState } from "react";
import { useQuote } from "./QuoteProvider";
import { fmt } from "@/lib/format";

export default function ReworkPanel() {
  const { data, m, st, c, summary } = useQuote();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [err, setErr] = useState("");

  async function submitRework(e) {
    e.preventDefault();
    if (!note.trim() && !c.anyClient) {
      setErr("Please enter a note or suggest prices in 'Your price' before requesting a rework.");
      return;
    }
    setErr("");
    setBusy(true);
    try {
      let pdfBase64 = null;
      try {
        const { makeReworkComparisonPDF } = await import("@/lib/reworkPdf");
        const blob = await makeReworkComparisonPDF({ data, m, st, c, note: note.trim() });
        pdfBase64 = await new Promise((r) => {
          const fr = new FileReader();
          fr.onload = () => r(String(fr.result).split(",")[1]);
          fr.readAsDataURL(blob);
        });
      } catch {
        // Proceed even if PDF generation fails
      }

      const res = await fetch("/api/rework", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: data.slug,
          rev: data.rev,
          note: note.trim(),
          totals: { works: c.w },
          state: st,
          summary: summary(),
          pdfBase64,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not send rework request.");
      setSent(json);
      setNote("");
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="band" id="rework" style={{ paddingTop: 28, paddingBottom: 28 }}>
      <div className="wrap">
        <div className="narrow" style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 14, padding: "22px 24px" }}>
          <p className="eyebrow" style={{ marginBottom: 6 }}>Want us to revise these prices?</p>
          <h3 className="t3" style={{ marginBottom: 8 }}>Check My Revisions &amp; Request Rework (Rev {data.rev})</h3>
          <p className="muted" style={{ fontSize: 13.5, marginBottom: 14 }}>
            Enter your preferred figures in <b>Your price ₹</b> above, add a message below, and send it to Ina SpaceWorks. We will review and share an updated revision.
          </p>

          {!sent ? (
            <form onSubmit={submitRework} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 13, background: "#faf8f5", padding: "8px 12px", borderRadius: 8, border: "1px solid #e7e2da" }}>
                Current selection total: <strong>₹ {fmt(c.w)}</strong>
                {c.anyClient ? " (with your suggested changes)" : ""}
              </div>
              <textarea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Write a note for our team (e.g. Please rework on these prices for carpentry and civil works)..."
                style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #cfc9be", font: "inherit", fontSize: 14 }}
              />
              {err && <div className="isw-alert isw-alert-err">{err}</div>}
              <div>
                <button type="submit" className="btn" disabled={busy}>
                  {busy ? "Sending Rework Request…" : "Send Rework Request to ISW"}
                </button>
              </div>
            </form>
          ) : (
            <div className="isw-alert isw-alert-ok">
              <strong>Rework request sent!</strong> Reference <code>{sent.reworkId}</code> recorded for Rev {data.rev}. Our team has been notified by email and will send you an updated revision shortly.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
