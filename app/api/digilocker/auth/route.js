import crypto from "crypto";
import { NextResponse } from "next/server";
import { signChallenge } from "@/lib/auth";
import { isRealDigiLockerConfigured } from "@/lib/digilocker";

export const runtime = "nodejs";

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const slug = String(searchParams.get("slug") || "").trim();
  const holderName = String(searchParams.get("name") || "").trim();
  const clientEmail = String(searchParams.get("email") || "").trim();
  const referer = req.headers.get("referer") || "";
  const isPreview = searchParams.get("preview") === "1" || /[?&]preview=1\b/.test(referer);

  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    return NextResponse.json({ error: "Invalid proposal slug" }, { status: 400 });
  }

  const state = crypto.randomBytes(16).toString("hex");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");

  const origin = new URL(req.url).origin;
  const redirectUri = process.env.DIGILOCKER_REDIRECT_URI || `${origin}/api/digilocker/callback`;

  const oauthCookie = signChallenge({
    state,
    codeVerifier,
    slug,
    holderName,
    clientEmail,
    preview: isPreview,
    redirectUri,
    exp: Date.now() + 15 * 60 * 1000,
  });

  let targetUrl;
  if (isRealDigiLockerConfigured()) {
    const authBase = process.env.DIGILOCKER_AUTH_URL || "https://digilocker.meripehchaan.gov.in/public/oauth2/1/authorize";
    const u = new URL(authBase);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("client_id", process.env.DIGILOCKER_CLIENT_ID);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("state", state);
    u.searchParams.set("code_challenge", codeChallenge);
    u.searchParams.set("code_challenge_method", "S256");
    targetUrl = u.toString();
  } else {
    const u = new URL(`${origin}/digilocker/sandbox`);
    u.searchParams.set("state", state);
    u.searchParams.set("slug", slug);
    if (holderName) u.searchParams.set("name", holderName);
    targetUrl = u.toString();
  }

  const res = NextResponse.redirect(targetUrl);
  res.cookies.set("isw_dl_oauth", oauthCookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 15 * 60,
  });
  return res;
}
