import crypto from "crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifySignedChallenge } from "@/lib/auth";
import { appendAuditLog } from "@/lib/db";
import {
  buildSandboxDocPdf,
  DIGILOCKER_DOCS,
  getDigiLockerConfig,
  isRealDigiLockerConfigured,
  saveDigiLockerSubmission,
  validateSubmittedDocs,
} from "@/lib/digilocker";

export const runtime = "nodejs";

function classifyDigiLockerDoc(doc) {
  const txt = `${doc.doctype || ""} ${doc.name || ""} ${doc.description || ""} ${doc.issuer || ""}`.toLowerCase();
  if (/aadhaar|adhaar|uidai/.test(txt)) return "aadhaar";
  if (/pan|income\s*tax|pan\s*card/.test(txt)) return "pan";
  if (/sign|esign|signature|dsc/.test(txt)) return "esign";
  return "other";
}

export async function GET(req) {
  const { searchParams, origin } = new URL(req.url);
  const state = searchParams.get("state") || "";
  const code = searchParams.get("code") || "";
  const errParam = searchParams.get("error");

  const jar = cookies();
  const oauth = verifySignedChallenge(jar.get("isw_dl_oauth")?.value || "");
  if (!oauth || oauth.state !== state || Date.now() > oauth.exp) {
    return NextResponse.redirect(`${origin}/?dl_err=invalid_state`);
  }

  const backBase = `${origin}/p/${oauth.slug}`;
  const pv = oauth.preview ? "preview=1&" : "";
  if (errParam || !code) {
    return NextResponse.redirect(`${backBase}?${pv}dl_err=${encodeURIComponent(errParam || "cancelled")}#accept`);
  }

  const cfg = getDigiLockerConfig();
  let holderName = oauth.holderName || "Client";
  let fetchedFiles = [];
  let mode = "sandbox";

  if (isRealDigiLockerConfigured()) {
    mode = "live";
    try {
      const tokenUrl = process.env.DIGILOCKER_TOKEN_URL || "https://digilocker.meripehchaan.gov.in/public/oauth2/1/token";
      const tokenRes = await fetch(tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          grant_type: "authorization_code",
          client_id: process.env.DIGILOCKER_CLIENT_ID,
          client_secret: process.env.DIGILOCKER_CLIENT_SECRET,
          redirect_uri: oauth.redirectUri,
          code_verifier: oauth.codeVerifier,
        }),
      });
      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.access_token) {
        return NextResponse.redirect(`${backBase}?dl_err=token_exchange_failed#accept`);
      }
      holderName = tokenJson.name || holderName;

      const issuedUrl = process.env.DIGILOCKER_ISSUED_URL || "https://digilocker.meripehchaan.gov.in/public/oauth2/2/files/issued";
      const issuedRes = await fetch(issuedUrl, {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const issuedJson = await issuedRes.json();
      const items = issuedJson.items || [];

      for (const it of items) {
        const type = classifyDigiLockerDoc(it);
        if (!cfg.requiredDocs.includes(type)) continue;
        const fileBase = process.env.DIGILOCKER_FILE_URL || "https://digilocker.meripehchaan.gov.in/public/oauth2/1/file";
        const fRes = await fetch(`${fileBase}/${encodeURIComponent(it.uri)}`, {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        });
        if (!fRes.ok) continue;
        const buf = Buffer.from(await fRes.arrayBuffer());
        const meta = DIGILOCKER_DOCS.find((d) => d.id === type) || { id: type, label: it.name || type, issuer: it.issuer || "DigiLocker" };
        fetchedFiles.push({
          type,
          label: meta.label,
          issuer: meta.issuer,
          uri: it.uri,
          filename: `${type}.pdf`,
          mime: fRes.headers.get("content-type") || "application/pdf",
          buffer: buf,
          verified: true,
        });
      }
    } catch {
      return NextResponse.redirect(`${backBase}?dl_err=digilocker_fetch_failed#accept`);
    }
  } else {
    // Sandbox OAuth exchange
    try {
      const parsed = JSON.parse(decodeURIComponent(escape(Buffer.from(code, "base64").toString("binary"))));
      holderName = parsed.holderName || holderName;
      const selected = Array.isArray(parsed.docs) ? parsed.docs : [];
      for (const docId of selected) {
        const meta = DIGILOCKER_DOCS.find((d) => d.id === docId);
        if (!meta) continue;
        const pdfBuf = buildSandboxDocPdf(meta, holderName, oauth.slug);
        fetchedFiles.push({
          type: meta.id,
          label: meta.label,
          issuer: meta.issuer,
          uri: `digilocker://sandbox/${meta.id}/${crypto.randomBytes(4).toString("hex")}`,
          filename: `${meta.id}.pdf`,
          mime: "application/pdf",
          buffer: pdfBuf,
          verified: true,
        });
      }
    } catch {
      return NextResponse.redirect(`${backBase}?dl_err=invalid_code#accept`);
    }
  }

  // Validate 2-of-3 (or admin-configured minRequired) rule
  const check = validateSubmittedDocs(fetchedFiles, cfg);
  if (!check.ok) {
    const missingNames = check.missing
      .map((id) => DIGILOCKER_DOCS.find((d) => d.id === id)?.label || id)
      .join(", ");
    return NextResponse.redirect(
      `${backBase}?${pv}dl_err=insufficient&dl_met=${check.metCount}&dl_min=${check.minRequired}&dl_missing=${encodeURIComponent(missingNames)}#accept`
    );
  }

  const submissionId = `dl_${crypto.randomBytes(6).toString("hex")}`;
  await saveDigiLockerSubmission(
    {
      id: submissionId,
      slug: oauth.slug,
      mode,
      holderName,
      clientEmail: oauth.clientEmail || "",
      metCount: check.metCount,
      minRequired: check.minRequired,
      adminDecision: "pending",
      adminRemarks: "",
      createdAt: new Date().toISOString(),
    },
    fetchedFiles
  );

  appendAuditLog({
    actor: holderName,
    action: "DIGILOCKER_VERIFIED",
    detail: `Submission ${submissionId} for /p/${oauth.slug} (${check.uniqueTypes.join(", ")})`,
    ip: "oauth-callback",
  });

  const res = NextResponse.redirect(
    `${backBase}?${pv}dl_ok=${encodeURIComponent(submissionId)}&dl_docs=${encodeURIComponent(check.uniqueTypes.join(","))}#accept`
  );
  res.cookies.delete("isw_dl_oauth");
  return res;
}
