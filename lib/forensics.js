import crypto from "crypto";
import { getSecretKey } from "@/lib/db";

function isPrivateIp(ip) {
  if (!ip || ip === "unknown") return true;
  return (
    ip === "::1" ||
    ip === "127.0.0.1" ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    ip.startsWith("172.16.") ||
    ip.startsWith("172.17.") ||
    ip.startsWith("172.18.") ||
    ip.startsWith("172.19.") ||
    ip.startsWith("172.2") ||
    ip.startsWith("172.30.") ||
    ip.startsWith("172.31.") ||
    ip.startsWith("fc") ||
    ip.startsWith("fd")
  );
}

export function parseUserAgentSummary(ua = "", clientHints = {}) {
  const s = String(ua || "");
  const modelHint = String(clientHints.model || "").trim();
  const platformHint = String(clientHints.platform || "").trim();
  const platformVer = String(clientHints.platformVersion || "").trim();

  let os = platformHint || "Unknown OS";
  if (!platformHint) {
    if (/Windows NT 10\.0/i.test(s)) os = "Windows 10/11";
    else if (/Windows/i.test(s)) os = "Windows";
    else if (/iPhone/i.test(s)) os = "iOS (iPhone)";
    else if (/iPad/i.test(s)) os = "iPadOS (iPad)";
    else if (/Android\s*([\d.]+)?/i.test(s)) os = `Android ${RegExp.$1 || ""}`.trim();
    else if (/Mac OS X/i.test(s)) os = "macOS";
    else if (/Linux/i.test(s)) os = "Linux";
  } else if (platformVer) {
    os = `${platformHint} ${platformVer}`;
  }

  let browser = "Unknown Browser";
  if (/Edg\/([\d.]+)/i.test(s)) browser = `Edge ${RegExp.$1.split(".")[0]}`;
  else if (/OPR\/([\d.]+)/i.test(s)) browser = `Opera ${RegExp.$1.split(".")[0]}`;
  else if (/Chrome\/([\d.]+)/i.test(s) && !/Edg/i.test(s)) browser = `Chrome ${RegExp.$1.split(".")[0]}`;
  else if (/Firefox\/([\d.]+)/i.test(s)) browser = `Firefox ${RegExp.$1.split(".")[0]}`;
  else if (/Version\/([\d.]+).*Safari/i.test(s)) browser = `Safari ${RegExp.$1.split(".")[0]}`;

  let deviceType = "Desktop";
  if (/iPhone|Android.*Mobile|Mobile/i.test(s) || clientHints.mobile === true) deviceType = "Mobile";
  else if (/iPad|Tablet/i.test(s)) deviceType = "Tablet";

  let deviceName = modelHint;
  if (!deviceName) {
    if (/iPhone/i.test(s)) deviceName = "Apple iPhone";
    else if (/iPad/i.test(s)) deviceName = "Apple iPad";
    else if (/Macintosh/i.test(s)) deviceName = "Apple Mac";
    else if (/Android[^;)]*;\s*([^;)]+?)(?:\sBuild|\))/i.test(s)) deviceName = RegExp.$1.trim();
    else if (/Windows/i.test(s)) deviceName = "Windows PC";
    else deviceName = deviceType;
  }

  return {
    deviceName,
    deviceType,
    os,
    browser,
    label: `${deviceName} · ${os} · ${browser}`,
  };
}

export async function extractNetworkForensics(req, ip) {
  const h = req.headers;
  const ipChain = h.get("x-forwarded-for") || h.get("x-real-ip") || ip;

  // 1. Vercel edge geo headers (zero latency, automatic in production)
  const vCity = h.get("x-vercel-ip-city") ? decodeURIComponent(h.get("x-vercel-ip-city")) : "";
  const vRegion = h.get("x-vercel-ip-country-region") || "";
  const vCountry = h.get("x-vercel-ip-country") || "";
  const vLat = h.get("x-vercel-ip-latitude") || "";
  const vLng = h.get("x-vercel-ip-longitude") || "";
  const vTz = h.get("x-vercel-ip-timezone") || "";
  const vAsn = h.get("x-vercel-ip-as-number") || "";

  let geo = {
    city: vCity,
    region: vRegion,
    country: vCountry,
    latitude: vLat,
    longitude: vLng,
    timezone: vTz,
    isp: vAsn ? `ASN ${vAsn}` : "",
    source: vCity || vCountry ? "vercel-edge" : "none",
  };

  // 2. Fallback server-side GeoIP lookup for public IPs when Vercel geo headers aren't present
  if (!geo.city && !isPrivateIp(ip)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1800);
      const res = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
        signal: ctrl.signal,
        headers: { Accept: "application/json" },
      });
      clearTimeout(timer);
      if (res.ok) {
        const j = await res.json();
        if (!j.error) {
          geo = {
            city: j.city || "",
            region: j.region || "",
            country: j.country_name || j.country || "",
            latitude: j.latitude != null ? String(j.latitude) : "",
            longitude: j.longitude != null ? String(j.longitude) : "",
            timezone: j.timezone || "",
            isp: j.org || j.asn || "",
            source: "ipapi",
          };
        }
      }
    } catch {
      // Non-fatal; keep IP alone
    }
  } else if (isPrivateIp(ip) && !geo.city) {
    geo = { ...geo, city: "Localhost / Private Network", source: "local" };
  }

  const locationSummary =
    [geo.city, geo.region, geo.country].filter(Boolean).join(", ") || "Unavailable";

  return {
    ipAddress: ip,
    ipChain,
    locationSummary,
    geo,
    serverClientHints: {
      uaPlatform: h.get("sec-ch-ua-platform") || "",
      uaMobile: h.get("sec-ch-ua-mobile") || "",
      uaModel: h.get("sec-ch-ua-model") || "",
    },
  };
}

export function signServerEvidenceSeal(payload) {
  return crypto
    .createHmac("sha256", getSecretKey())
    .update(JSON.stringify(payload))
    .digest("hex");
}
