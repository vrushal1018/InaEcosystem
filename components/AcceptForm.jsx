"use client";
import { useEffect, useState } from "react";
import { useQuote } from "./QuoteProvider";
import MapPicker from "./MapPicker";
import { Divider } from "./Brand";
import { fmt } from "@/lib/format";
import { formatAddress } from "@/lib/quote";

const FIELDS = [["flat", "Flat / unit no.", true], ["floor", "Floor no.", true], ["building", "Building name", true], ["location", "Location / area", true], ["landmark", "Landmark", false], ["details", "Other details", false], ["city", "City", true], ["state", "State", true], ["pin", "PIN code", true]];

export default function AcceptForm() {
  const { data, m, st, c, summary } = useQuote();
  const key = "isw-accept-" + data.slug + "-r" + data.rev;
  const [f, setF] = useState({ name: "", mobile: "", email: "", ...data.client.defaultAddress });
  const [pin, setPin] = useState(null);
  const [ok, setOk] = useState(false);
  const [bad, setBad] = useState([]);
  const [err, setErr] = useState("");
  const [acc, setAcc] = useState(null);
  const [busy, setBusy] = useState("");
  const [sent, setSent] = useState(null);
  const [dlCfg, setDlCfg] = useState({ requiredDocs: ["aadhaar", "pan", "esign"], minRequired: 2, availableDocs: [] });
  const [dlSub, setDlSub] = useState(null); // { id, docs }
  const [dlErr, setDlErr] = useState("");

  useEffect(() => {
    try { const a = JSON.parse(localStorage.getItem(key) || "null"); if (a) setAcc(a); } catch (e) {}
    const dlKey = "isw-dl-" + data.slug;
    try {
      const savedDl = JSON.parse(localStorage.getItem(dlKey) || "null");
      if (savedDl?.id) setDlSub(savedDl);
    } catch {}
    fetch("/api/digilocker/config").then((r) => r.json()).then(setDlCfg).catch(() => {});

    const sp = new URLSearchParams(window.location.search);
    const okId = sp.get("dl_ok");
    const okDocs = sp.get("dl_docs");
    const errCode = sp.get("dl_err");
    if (okId) {
      const rec = { id: okId, docs: (okDocs || "").split(",").filter(Boolean) };
      setDlSub(rec);
      setDlErr("");
      try { localStorage.setItem(dlKey, JSON.stringify(rec)); } catch {}
    } else if (errCode) {
      const missing = sp.get("dl_missing");
      const met = sp.get("dl_met");
      const min = sp.get("dl_min");
      setDlErr(
        errCode === "insufficient"
          ? `Only ${met} of ${min} required DigiLocker documents shared. Missing: ${missing}. Please reconnect DigiLocker.`
          : `DigiLocker verification incomplete (${errCode}). Please try again.`
      );
    }
  }, [key, data.slug]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const validate = () => {
    const b = ["name", "mobile", "email", ...FIELDS.filter((x) => x[2]).map((x) => x[0])].filter((k) => !String(f[k]).trim());
    const mob = f.mobile.replace(/[^0-9]/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
    if (f.mobile && !/^[6-9]\d{9}$/.test(mob)) b.push("mobile");
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) b.push("email");
    if (f.pin && !/^\d{6}$/.test(f.pin)) b.push("pin");
    return { b, mob };
  };

  const submit = async (e) => {
    e.preventDefault();
    const { b, mob } = validate(); setBad(b);
    if (b.length) { setErr("Please check the highlighted fields: a 10-digit mobile, a valid email and a 6-digit PIN."); return; }
    if (!dlSub?.id) { setErr(`Please connect DigiLocker and share at least ${dlCfg.minRequired || 2} of ${dlCfg.requiredDocs?.length || 3} required documents before accepting.`); return; }
    if (!ok) { setErr("Please confirm you have read the proposal."); return; }
    setErr(""); setBusy("Preparing your copy…");
    const a = { name: f.name.trim(), mobile: "+91" + mob, email: f.email.trim(), address: formatAddress(f), addressParts: f, pin, acceptedAt: new Date().toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" }) };
    try {
      const { makeAcceptedPDF } = await import("@/lib/pdf");
      const blob = await makeAcceptedPDF({ data, m, st, c, acc: a });
      const b64 = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1]); fr.readAsDataURL(blob); });
      setBusy("Sending your copy by email and WhatsApp…");
      const res = await fetch("/api/accept", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: data.slug, rev: data.rev, acceptance: a, state: st, totals: { works: c.w, recommended: c.rt, fee: data.money.fee }, summary: summary(), digilockerSubmissionId: dlSub.id, pdfBase64: b64 }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(out.error || "Could not complete acceptance."); setBusy(""); return; }
      setSent(out);
      const url = URL.createObjectURL(blob);
      const rec = { ...a, pdfUrl: url, id: out.id };
      setAcc(rec);
      try { localStorage.setItem(key, JSON.stringify({ ...a, id: out.id })); } catch (e) {}
    } catch (x) { setErr("Something went wrong. Please try again, or WhatsApp us."); }
    setBusy("");
  };

  const download = async () => {
    setBusy("Preparing your copy…");
    const { makeAcceptedPDF } = await import("@/lib/pdf");
    const blob = await makeAcceptedPDF({ data, m, st, c, acc });
    const u = URL.createObjectURL(blob), l = document.createElement("a");
    l.href = u; l.download = `ISW_Proposal_${data.slug}_Accepted.pdf`; document.body.appendChild(l); l.click(); l.remove(); setBusy("");
  };

  const fld = (k, label, req, props = {}) => (
    <label className={"fl" + (props.full ? " full" : "")} key={k}>{label}{req ? " *" : ""}
      <input type={props.type || "text"} value={f[k]} onChange={set(k)} className={bad.includes(k) ? "bad" : ""} required={req} inputMode={props.inputMode} placeholder={props.placeholder || (req ? "" : "Optional")} autoComplete={props.ac} maxLength={props.max} />
    </label>
  );

  return (
    <section className="band acc" id="accept"><div className="wrap c">
      <img src={acc ? "/img/dot-done-blue.svg" : "/img/dot-hello-blue.svg"} alt={"Dot, the Ina SpaceWorks assistant" + (acc ? ": done" : ", saying hello")} width={64} height={72} style={{ display: "block", margin: "0 auto 14px" }} />
      <h2 className="t2">Ready to <b>begin?</b></h2>
      <Divider />
      {!acc ? (
        <>
          <p style={{ maxWidth: "52ch", margin: "0 auto" }}>Accept this proposal with the items you have selected. We then issue the contractor&apos;s work order within the ₹19 lakh contract value.</p>
          <form className="form wide" onSubmit={submit} noValidate>
            <fieldset><legend>Your details</legend><div className="fg2">
              {fld("name", "Full name", true, { full: true, ac: "name" })}
              {fld("mobile", "Mobile (WhatsApp)", true, { type: "tel", inputMode: "tel", placeholder: "10-digit mobile", ac: "tel" })}
              {fld("email", "Email", true, { type: "email", placeholder: "name@example.com", ac: "email" })}
            </div></fieldset>
            <fieldset><legend>Site address</legend><div className="fg2">
              {FIELDS.map(([k, l, r]) => fld(k, l, r, k === "pin" ? { inputMode: "numeric", max: 6, placeholder: "6 digits", ac: "postal-code" } : k === "details" ? { placeholder: "Wing, tower, gate no. (optional)" } : {}))}
              {/* Hidden for now until Google Maps API key is configured:
              <MapPicker center={data.client.mapCenter} value={pin} onPin={setPin}
                onAddress={(g) => setF((x) => ({ ...x, city: x.city || g.city, state: x.state || g.state, pin: x.pin || g.pin, location: x.location || g.location }))} />
              */}
            </div></fieldset>
            <fieldset><legend>Security Verification (DigiLocker Only)</legend>
              <div style={{ fontSize: 13.5, color: "#333", marginBottom: 10 }}>
                Required documents:{" "}
                <strong>
                  {(dlCfg.requiredDocs || ["aadhaar", "pan", "esign"])
                    .map((id) => dlCfg.availableDocs?.find((d) => d.id === id)?.label || id.toUpperCase())
                    .join(" | ")}
                </strong>{" "}
                — <strong>Minimum {dlCfg.minRequired || 2} of {(dlCfg.requiredDocs || []).length || 3} required</strong> (gallery uploads are disabled; authorization via DigiLocker only).
              </div>
              {dlErr && <div className="isw-alert isw-alert-err" style={{ marginBottom: 10 }}>{dlErr}</div>}
              {dlSub?.id ? (
                <div className="isw-alert isw-alert-ok" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span>
                    <strong>✓ DigiLocker Verified</strong> ({dlSub.docs.map((d) => d.toUpperCase()).join(", ")}) · Ref <code>{dlSub.id}</code>
                  </span>
                  <a
                    className="btn"
                    style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }}
                    href={`/api/digilocker/auth?slug=${encodeURIComponent(data.slug)}&name=${encodeURIComponent(f.name || "")}&email=${encodeURIComponent(f.email || "")}`}
                  >
                    Re-verify DigiLocker
                  </a>
                </div>
              ) : (
                <a
                  className="btn pri"
                  href={`/api/digilocker/auth?slug=${encodeURIComponent(data.slug)}&name=${encodeURIComponent(f.name || "")}&email=${encodeURIComponent(f.email || "")}`}
                >
                  Connect DigiLocker &amp; Share Documents
                </a>
              )}
            </fieldset>
            <label className="chk"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I have read the quotation, payment schedule and terms in this proposal.</label>
            <div className="err" role="alert">{err}</div>
            <div className="btns"><button className="btn pri" type="submit" disabled={!!busy}>{busy || "Accept proposal"}</button>
              <a className="btn" href={`https://wa.me/${data.company.whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp us</a></div>
          </form>
        </>
      ) : (
        <div className="stamp">
          <div className="st-k">Proposal accepted</div>
          <div className="st-n">{acc.name}</div>
          <div>{acc.acceptedAt}</div>
          <div className="st-v">Works ₹ {fmt(c.w)} · Fee ₹ {fmt(data.money.fee)} · GST extra if applicable</div>
          <div className="note" style={{ marginTop: 6 }}>{acc.address}<br />{acc.mobile} · {acc.email}</div>
          <div className="btns" style={{ marginTop: 16 }}><button className="btn pri" type="button" onClick={download} disabled={!!busy}>{busy || "Download accepted copy (PDF)"}</button></div>
          <div className="note sending">
            {sent ? <>A copy was {sent.email === "sent" ? "emailed to " + acc.email : "not emailed (" + (sent.email || "pending") + ")"} and {sent.whatsapp === "sent" ? "sent on WhatsApp to " + acc.mobile : "not sent on WhatsApp (" + (sent.whatsapp || "pending") + ")"}. Ina SpaceWorks has received your acceptance.</> : "Your acceptance is recorded."}
          </div>
        </div>
      )}
    </div></section>
  );
}
