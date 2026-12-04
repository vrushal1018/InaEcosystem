"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BrandSymbols } from "@/components/Brand";

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState("credentials"); // credentials | 2fa
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [uniqueId, setUniqueId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [employee, setEmployee] = useState(null);
  const [delivery, setDelivery] = useState("");
  const [devOtp, setDevOtp] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, mobile, uniqueId }),
      });
      const text = await res.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch {
        setError(`Server error (HTTP ${res.status}). Check server logs or env configuration.`);
        return;
      }
      if (!res.ok) {
        setError(data.error || `Login verification failed (HTTP ${res.status}).`);
        return;
      }
      setChallengeId(data.challengeId);
      setEmployee(data.employee);
      setDelivery(data.delivery || "");
      setDevOtp(data.devOtp || "");
      setStep("2fa");
    } catch {
      setError("Network error while verifying credentials.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify2FA(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/verify-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "2FA verification failed.");
        return;
      }
      router.push(data.redirectTo || "/panel");
      router.refresh();
    } catch {
      setError("Network error while verifying 2FA.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="isw-auth-shell">
      <BrandSymbols />
      <div className="isw-auth-card">
        <div className="isw-auth-head">
          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
            <use href="#ina-i" />
          </svg>
          <div>
            <p className="eyebrow">Ina SpaceWorks · Internal Portal</p>
            <h1 className="t2" style={{ marginTop: 4 }}>
              {step === "credentials" ? "Employee Login" : "2FA Verification"}
            </h1>
          </div>
        </div>

        {step === "credentials" ? (
          <form onSubmit={handleLogin} className="isw-form-stack">
            <p className="muted" style={{ fontSize: 14 }}>
              Verify your ISW email address, registered mobile number, and employee unique ID to receive a 2FA code.
            </p>
            <label className="isw-field">
              <span>Email address</span>
              <input
                type="email"
                required
                placeholder="evolve@inaspaceworks.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="isw-field">
              <span>Mobile number</span>
              <input
                type="tel"
                required
                placeholder="+91 98200 00001"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </label>
            <label className="isw-field">
              <span>Unique ID</span>
              <input
                type="text"
                required
                placeholder="ISW-EMP-001 or ISW-ADM-001"
                value={uniqueId}
                onChange={(e) => setUniqueId(e.target.value)}
              />
            </label>

            {error && <div className="isw-alert isw-alert-err">{error}</div>}

            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? "Verifying & sending 2FA..." : "Verify & Send 2FA Code"}
            </button>

            <div className="isw-dev-hint">
              <strong>Seeded accounts (local):</strong>
              <div>Admin: <code>jaisalil.s@inaspaceworks.com</code> · <code>+919156802555</code> · <code>ISW-ADM-001</code></div>
              <div>Staff: <code>evolve@inaspaceworks.com</code> · <code>+919820000001</code> · <code>ISW-EMP-001</code></div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerify2FA} className="isw-form-stack">
            <p className="muted" style={{ fontSize: 14 }}>
              Welcome <strong>{employee?.name}</strong> ({employee?.uniqueId}). Enter the 6-digit verification code to generate your ID token.
            </p>
            {devOtp && (
              <div className="isw-alert isw-alert-info">
                SMTP not configured in local env — Dev 2FA Code: <strong>{devOtp}</strong>
              </div>
            )}
            {!devOtp && delivery && delivery !== "sent" && (
              <div className="isw-alert isw-alert-err">
                2FA email could not be sent ({delivery}). Check SMTP_HOST, SMTP_USER, SMTP_PASS in your host Environment Variables.
              </div>
            )}
            <label className="isw-field">
              <span>6-digit 2FA code</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </label>

            {error && <div className="isw-alert isw-alert-err">{error}</div>}

            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "Generating ID Token..." : "Verify & Sign In"}
              </button>
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setStep("credentials");
                  setCode("");
                  setError("");
                }}
              >
                Back
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
