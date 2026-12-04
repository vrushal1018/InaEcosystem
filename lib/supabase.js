const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
export const STORAGE_BUCKET = "isw-files";

export function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

function headers(extra = {}) {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    ...extra,
  };
}

export async function sbSelect(table, query = "") {
  if (!isSupabaseConfigured()) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query ? `?${query}` : ""}`, {
      headers: headers({ Accept: "application/json" }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function sbUpsert(table, row, onConflict = "slug") {
  if (!isSupabaseConfigured()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
      method: "POST",
      headers: headers({
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      }),
      body: JSON.stringify(row),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sbInsert(table, row) {
  if (!isSupabaseConfigured()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
      method: "POST",
      headers: headers({
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      }),
      body: JSON.stringify(row),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sbUploadFile(objectPath, buffer, contentType = "application/octet-stream") {
  if (!isSupabaseConfigured()) return false;
  const cleanPath = objectPath.replace(/^\/+/, "");
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${cleanPath}`, {
      method: "POST",
      headers: headers({
        "Content-Type": contentType,
        "x-upsert": "true",
      }),
      body: buffer,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sbDownloadFile(objectPath) {
  if (!isSupabaseConfigured()) return null;
  const cleanPath = objectPath.replace(/^\/+/, "");
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${cleanPath}`, {
      headers: headers(),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  } catch {
    return null;
  }
}
