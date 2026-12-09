"use client";
import { useEffect, useState } from "react";
import { useQuote } from "./QuoteProvider";
import { Divider } from "./Brand";
import { fmt } from "@/lib/format";
import { formatAddress } from "@/lib/quote";

const FIELDS = [
  ["flat", "Flat / unit no.", true],
  ["floor", "Floor no.", true],
  ["building", "Building name", true],
  ["location", "Location / area", true],
  ["landmark", "Landmark", false],
  ["details", "Other details", false],
  ["city", "City", true],
  ["state", "State", true],
  ["pin", "PIN code", true],
];

const CONSENT_TEXT =
  "I have read the quotation, payment schedule, and terms in this proposal, and I am authorized by my organization to accept this commercial proposal electronically.";

export default function AcceptForm() {
  const { data, m, st, c, summary } = useQuote();
  const key = "isw-accept-" + data.slug + "-r" + data.rev;
  const [f, setF] = useState({
    name: "",
    company: "",
    designation: "",
    mobile: "",
    email: "",
    ...data.client.defaultAddress,
  });
  const [pin] = useState(null);
  const [ok, setOk] = useState(false);
  const [consentCheckedAt, setConsentCheckedAt] = useState(null);
  const [pageOpenedAt] = useState(() => new Date().toISOString());
  const [bad, setBad] = useState([]);
  const [err, setErr] = useState("");
  const [acc, setAcc] = useState(null);
  const [busy, setBusy] = useState("");
  const [sent, setSent] = useState(null);

  // OTP states for Email & Mobile verification
  const [emailOtpState, setEmailOtpState] = useState({
    challengeToken: "",
    code: "",
    sending: false,
    verifying: false,
    verifiedToken: "",
    otpRecordId: "",
    verifiedAt: "",
    previewOtp: "",
    msg: "",
    err: "",
  });
  const [mobileOtpState, setMobileOtpState] = useState({
    challengeToken: "",
    code: "",
    sending: false,
    verifying: false,
    verifiedToken: "",
    otpRecordId: "",
    verifiedAt: "",
    previewOtp: "",
    msg: "",
    err: "",
  });

  useEffect(() => {
    try {
      const a = JSON.parse(localStorage.getItem(key) || "null");
      if (a) setAcc(a);
    } catch {}
  }, [key]);

  const set = (k) => (e) => {
    const val = e.target.value;
    setF((prev) => ({ ...prev, [k]: val }));
    if (k === "email" && emailOtpState.verifiedToken) {
      setEmailOtpState((s) => ({ ...s, verifiedToken: "", otpRecordId: "", challengeToken: "", code: "", msg: "", err: "" }));
    }
    if (k === "mobile" && mobileOtpState.verifiedToken) {
      setMobileOtpState((s) => ({ ...s, verifiedToken: "", otpRecordId: "", challengeToken: "", code: "", msg: "", err: "" }));
    }
  };

  const sendOtp = async (channel) => {
    const isEmail = channel === "email";
    const setter = isEmail ? setEmailOtpState : setMobileOtpState;
    const target = isEmail ? f.email.trim() : f.mobile.trim();

    if (!target) {
      setter((s) => ({ ...s, err: `Enter your ${channel} first.` }));
      return;
    }

    setter((s) => ({ ...s, sending: true, err: "", msg: "", previewOtp: "" }));
    try {
      const res = await fetch("/api/accept/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: data.slug, channel, target, name: f.name.trim() }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setter((s) => ({ ...s, sending: false, err: out.error || `Could not send ${channel} OTP.` }));
        return;
      }
      setter((s) => ({
        ...s,
        sending: false,
        challengeToken: out.challengeToken,
        otpRecordId: out.otpRecordId,
        previewOtp: out.previewOtp || "",
        msg:
          out.delivery === "sent"
            ? `6-digit OTP sent to ${out.target} via ${out.provider}.`
            : `OTP generated (${out.otpRecordId}). Enter the 6-digit code below.`,
      }));
    } catch {
      setter((s) => ({ ...s, sending: false, err: `Network error sending ${channel} OTP.` }));
    }
  };

  const verifyOtp = async (channel) => {
    const isEmail = channel === "email";
    const state = isEmail ? emailOtpState : mobileOtpState;
    const setter = isEmail ? setEmailOtpState : setMobileOtpState;

    if (!state.challengeToken || !/^\d{6}$/.test(state.code.trim())) {
      setter((s) => ({ ...s, err: "Enter the 6-digit OTP code." }));
      return;
    }
    setter((s) => ({ ...s, verifying: true, err: "" }));
    try {
      const res = await fetch("/api/accept/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken: state.challengeToken, otp: state.code.trim() }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setter((s) => ({ ...s, verifying: false, err: out.error || "Invalid OTP." }));
        return;
      }
      setter((s) => ({
        ...s,
        verifying: false,
        verifiedToken: out.verifiedToken,
        otpRecordId: out.otpRecordId,
        verifiedAt: out.verifiedAt,
        previewOtp: "",
        msg: `Verified (${out.otpRecordId})`,
      }));
    } catch {
      setter((s) => ({ ...s, verifying: false, err: "Network error verifying OTP." }));
    }
  };

  const validate = () => {
    const b = ["name", "company", "designation", "mobile", "email", ...FIELDS.filter((x) => x[2]).map((x) => x[0])].filter(
      (k) => !String(f[k] || "").trim()
    );
    const mob = f.mobile.replace(/[^0-9]/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
    if (f.mobile && !/^[6-9]\d{9}$/.test(mob)) b.push("mobile");
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) b.push("email");
    if (f.pin && !/^\d{6}$/.test(f.pin)) b.push("pin");
    return { b, mob };
  };

  const submit = async (e) => {
    e.preventDefault();
    const { b, mob } = validate();
    setBad(b);
    if (b.length) {
      setErr("Please fill all required fields: full name, company, designation, 10-digit mobile, valid email, and site address with 6-digit PIN.");
      return;
    }
    if (!emailOtpState.verifiedToken) {
      setErr("Please verify your email address via OTP before accepting.");
      return;
    }
    if (!mobileOtpState.verifiedToken) {
      setErr("Please verify your mobile number via OTP before accepting.");
      return;
    }
    if (!ok) {
      setErr("Please check the consent box confirming you agree to the proposal terms.");
      return;
    }

    setErr("");
    setBusy("Preparing your copy…");
    const a = {
      name: f.name.trim(),
      company: f.company.trim(),
      designation: f.designation.trim(),
      mobile: "+91" + mob,
      email: f.email.trim().toLowerCase(),
      address: formatAddress(f),
      addressParts: f,
      pin,
      acceptedAt: new Date().toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" }),
    };

    try {
      const { makeAcceptedPDF } = await import("@/lib/pdf");
      const blob = await makeAcceptedPDF({ data, m, st, c, acc: a });
      const b64 = await new Promise((r) => {
        const fr = new FileReader();
        fr.onload = () => r(String(fr.result).split(",")[1]);
        fr.readAsDataURL(blob);
      });

      let highEntropy = {};
      try {
        if (navigator.userAgentData?.getHighEntropyValues) {
          highEntropy = await navigator.userAgentData.getHighEntropyValues(["model", "platform", "platformVersion", "mobile"]);
        }
      } catch {}

      const reviewDurationSeconds = Math.max(0, Math.round((Date.now() - new Date(pageOpenedAt).getTime()) / 1000));

      setBusy("Recording tamper-evident acceptance & generating certificate…");
      const res = await fetch("/api/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: data.slug,
          rev: data.rev,
          acceptance: a,
          state: st,
          totals: { works: c.w, recommended: c.rt, fee: data.money.fee },
          summary: summary(),
          verification: {
            emailVerifiedToken: emailOtpState.verifiedToken,
            mobileVerifiedToken: mobileOtpState.verifiedToken,
            consentText: CONSENT_TEXT,
            consentCheckedAt: consentCheckedAt || new Date().toISOString(),
            pageOpenedAt,
            reviewDurationSeconds,
            acceptedFromUrl: typeof window !== "undefined" ? window.location.href : "",
            referrer: typeof document !== "undefined" ? document.referrer || "" : "",
            clientDevice: {
              userAgent: navigator.userAgent,
              model: highEntropy.model || "",
              platform: highEntropy.platform || navigator.platform || "",
              platformVersion: highEntropy.platformVersion || "",
              mobile: typeof highEntropy.mobile === "boolean" ? highEntropy.mobile : undefined,
              language: navigator.language || "",
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
              screen: typeof window !== "undefined" ? `${window.screen?.width || 0}x${window.screen?.height || 0} @${window.devicePixelRatio || 1}x` : "",
              cores: navigator.hardwareConcurrency || null,
              memoryGb: navigator.deviceMemory || null,
              touchPoints: navigator.maxTouchPoints || 0,
            },
          },
          pdfBase64: b64,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(out.error || "Could not complete acceptance.");
        setBusy("");
        return;
      }
      setSent(out);
      const url = URL.createObjectURL(blob);
      const rec = {
        ...a,
        pdfUrl: url,
        id: out.id,
        transactionId: out.transactionId,
      };
      setAcc(rec);
      try {
        localStorage.setItem(key, JSON.stringify({ ...rec, pdfUrl: undefined }));
      } catch {}
    } catch {
      setErr("Something went wrong. Please try again, or WhatsApp us.");
    }
    setBusy("");
  };

  const download = async () => {
    setBusy("Preparing your copy…");
    const { makeAcceptedPDF } = await import("@/lib/pdf");
    const blob = await makeAcceptedPDF({ data, m, st, c, acc });
    const u = URL.createObjectURL(blob);
    const l = document.createElement("a");
    l.href = u;
    l.download = `ISW_Proposal_${data.slug}_Accepted.pdf`;
    document.body.appendChild(l);
    l.click();
    l.remove();
    setBusy("");
  };

  const fld = (k, label, req, props = {}) => (
    <label className={"fl" + (props.full ? " full" : "")} key={k}>
      {label}
      {req ? " *" : ""}
      <input
        type={props.type || "text"}
        value={f[k]}
        onChange={set(k)}
        className={bad.includes(k) ? "bad" : ""}
        required={req}
        inputMode={props.inputMode}
        placeholder={props.placeholder || (req ? "" : "Optional")}
        autoComplete={props.ac}
        maxLength={props.max}
      />
    </label>
  );

  const renderOtpBox = (channel, state, setState) => (
    <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 8, background: "#faf8f5", border: "1px solid #e2ddd5", fontSize: 12.5 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <strong>
          {channel === "email" ? "Email Verification (OTP)" : "Mobile Verification (OTP)"}{" "}
          {state.verifiedToken ? <span style={{ color: "#176335" }}>✓ Verified ({state.otpRecordId})</span> : ""}
        </strong>
        {!state.verifiedToken && (
          <button
            type="button"
            className="btn"
            style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
            onClick={() => sendOtp(channel)}
            disabled={state.sending}
          >
            {state.sending ? "Sending…" : state.challengeToken ? "Resend OTP" : `Send ${channel === "email" ? "Email" : "Mobile"} OTP`}
          </button>
        )}
      </div>

      {state.previewOtp && !state.verifiedToken && (
        <div style={{ marginTop: 6, padding: "6px 8px", background: "#fff8dc", borderRadius: 6, color: "#7a4b00" }}>
          Preview/Sandbox OTP (SMS gateway not configured): <strong>{state.previewOtp}</strong>
        </div>
      )}

      {state.challengeToken && !state.verifiedToken && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="6-digit OTP"
            value={state.code}
            onChange={(e) => setState((s) => ({ ...s, code: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
            style={{ maxWidth: 140, padding: "6px 10px", borderRadius: 6, border: "1px solid #ccc", fontSize: 13 }}
          />
          <button
            type="button"
            className="btn pri"
            style={{ minHeight: 34, padding: "5px 12px", fontSize: 12 }}
            onClick={() => verifyOtp(channel)}
            disabled={state.verifying}
          >
            {state.verifying ? "Verifying…" : "Verify OTP"}
          </button>
        </div>
      )}

      {state.msg && <div style={{ marginTop: 6, color: "#176335" }}>{state.msg}</div>}
      {state.err && <div style={{ marginTop: 6, color: "#9b1c1c" }}>{state.err}</div>}
    </div>
  );

  return (
    <section className="band acc" id="accept">
      <div className="wrap c">
        {acc ? (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="-6 -2 66 74"
            width={64}
            height={72}
            role="img"
            aria-label="Dot, the Ina SpaceWorks assistant: done"
            style={{ display: "block", margin: "0 auto 14px" }}
          >
            <path d="M23.50 15.35L0.00 15.35L0.49 15.76L27.20 38.98L27.20 69.37L43.53 69.37L43.53 31.90Z" fill="#2495D3" />
            <circle cx="35.34" cy="9.07" r="9.07" fill="#2495D3" />
            <path d="M30.4 10.2 Q32.0 7.8 33.6 10.2" fill="none" stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M36.6 10.2 Q38.2 7.8 39.8 10.2" fill="none" stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round" />
            <path d="M48.0 9.6 L51.0 12.8 L57.0 5.4" fill="none" stroke="#2495D3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="-6 -2 66 74"
            width={64}
            height={72}
            role="img"
            aria-label="Dot, the Ina SpaceWorks assistant, saying hello"
            style={{ display: "block", margin: "0 auto 14px" }}
          >
            <path d="M23.50 15.35L0.00 15.35L0.49 15.76L27.20 38.98L27.20 69.37L43.53 69.37L43.53 31.90Z" fill="#2495D3" />
            <circle cx="35.34" cy="9.07" r="9.07" fill="#2495D3" />
            <rect x="30.95" y="7.5" width="2.1" height="3.8" rx="1.05" fill="#FFFFFF" />
            <rect x="37.15" y="7.5" width="2.1" height="3.8" rx="1.05" fill="#FFFFFF" />
            <path d="M-3.2 9.6 L-1.4 12.2 M-0.2 6.8 L0.6 10.6 M3.4 6.4 L3.0 10.4" fill="none" stroke="#2495D3" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        <h2 className="t2">
          Ready to <b>begin?</b>
        </h2>
        <Divider />
        {!acc ? (
          <>
            <p style={{ maxWidth: "56ch", margin: "0 auto" }}>
              Accept this proposal with the items you have selected. Email and mobile OTP verification are recorded in a tamper-evident acceptance certificate.
            </p>
            <form className="form wide" onSubmit={submit} noValidate>
              <fieldset>
                <legend>Authorized signatory details</legend>
                <div className="fg2">
                  {fld("name", "Full name", true, { full: true, ac: "name" })}
                  {fld("company", "Company / organization", true, { ac: "organization" })}
                  {fld("designation", "Designation / role", true, { ac: "organization-title", placeholder: "e.g. Director, Procurement Lead" })}
                  {fld("email", "Work / official email", true, { type: "email", placeholder: "name@company.com", ac: "email" })}
                  {fld("mobile", "Mobile (WhatsApp / SMS)", true, { type: "tel", inputMode: "tel", placeholder: "10-digit mobile", ac: "tel" })}
                </div>
                {renderOtpBox("email", emailOtpState, setEmailOtpState)}
                {renderOtpBox("mobile", mobileOtpState, setMobileOtpState)}
              </fieldset>

              <fieldset>
                <legend>Site address</legend>
                <div className="fg2">
                  {FIELDS.map(([k, l, r]) =>
                    fld(
                      k,
                      l,
                      r,
                      k === "pin"
                        ? { inputMode: "numeric", max: 6, placeholder: "6 digits", ac: "postal-code" }
                        : k === "details"
                        ? { placeholder: "Wing, tower, gate no. (optional)" }
                        : {}
                    )
                  )}
                </div>
              </fieldset>

              <label className="chk">
                <input
                  type="checkbox"
                  checked={ok}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setOk(checked);
                    setConsentCheckedAt(checked ? new Date().toISOString() : null);
                  }}
                />{" "}
                {CONSENT_TEXT}
              </label>

              <div className="err" role="alert">
                {err}
              </div>
              <div className="btns">
                <button className="btn pri" type="submit" disabled={!!busy}>
                  {busy || "Accept proposal & generate certificate"}
                </button>
                <a className="btn" href={`https://wa.me/${data.company.whatsapp}`} target="_blank" rel="noopener noreferrer">
                  WhatsApp us
                </a>
              </div>
            </form>
          </>
        ) : (
          <div className="stamp">
            <div className="st-k">Proposal accepted · Tamper-evident record</div>
            <div className="st-n">
              {acc.name}
              {acc.company ? ` (${acc.designation ? acc.designation + ", " : ""}${acc.company})` : ""}
            </div>
            <div>{acc.acceptedAt}</div>
            <div className="st-v">Works ₹ {fmt(c.w)} · Fee ₹ {fmt(data.money.fee)} · GST extra if applicable</div>
            <div className="note" style={{ marginTop: 6 }}>
              {acc.address}
              <br />
              {acc.mobile} · {acc.email}
            </div>
            {acc.transactionId && (
              <div className="note" style={{ marginTop: 8, fontSize: 12 }}>
                Reference / Transaction ID: <code>{acc.transactionId}</code>
              </div>
            )}
            <div className="btns" style={{ marginTop: 16 }}>
              <button className="btn pri" type="button" onClick={download} disabled={!!busy}>
                {busy || "Download accepted copy (PDF)"}
              </button>
            </div>
            <div className="note sending">
              {sent ? (
                <>
                  A copy was {sent.email === "sent" ? "emailed to " + acc.email : "not emailed (" + (sent.email || "pending") + ")"} and{" "}
                  {sent.whatsapp === "sent" ? "sent on WhatsApp to " + acc.mobile : "not sent on WhatsApp (" + (sent.whatsapp || "pending") + ")"}. Ina SpaceWorks has received your acceptance.
                </>
              ) : (
                "Your acceptance and evidence certificate are recorded."
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
