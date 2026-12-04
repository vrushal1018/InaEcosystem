import fs from "fs";
import os from "os";
import path from "path";
import { getWritableDataDir } from "./storage";
import { isSupabaseConfigured, sbSelect, sbUpsert } from "./supabase";

const BUNDLED_DIR = path.join(process.cwd(), "data", "proposals");
const TMP_DIR = path.join(os.tmpdir(), "isw-data", "proposals");

export function listProposals() {
  const slugs = new Set();
  for (const dir of [TMP_DIR, BUNDLED_DIR]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(".json")) slugs.add(f.replace(/\.json$/, ""));
    }
  }
  return [...slugs];
}

export function getProposal(slug) {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  for (const dir of [TMP_DIR, BUNDLED_DIR]) {
    const file = path.join(dir, slug + ".json");
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    }
  }
  return null;
}

export async function listProposalsAsync() {
  const slugs = new Set(listProposals());
  if (isSupabaseConfigured()) {
    const rows = await sbSelect("isw_proposals", "select=slug&order=updated_at.desc&limit=200");
    if (Array.isArray(rows)) {
      rows.forEach((r) => r?.slug && slugs.add(r.slug));
    }
  }
  return [...slugs];
}

export async function getProposalAsync(slug) {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  if (isSupabaseConfigured()) {
    const rows = await sbSelect("isw_proposals", `slug=eq.${encodeURIComponent(slug)}&select=data&limit=1`);
    if (Array.isArray(rows) && rows[0]?.data) {
      return rows[0].data;
    }
  }
  return getProposal(slug);
}

export async function saveProposalAsync(proposalJson) {
  const slug = proposalJson.slug;
  try {
    const outPath = path.join(getWritableDataDir("proposals"), `${slug}.json`);
    fs.writeFileSync(outPath, JSON.stringify(proposalJson, null, 2), "utf8");
  } catch {
    // ignore local write failure
  }
  if (isSupabaseConfigured()) {
    await sbUpsert(
      "isw_proposals",
      {
        slug,
        status: proposalJson.status || "published",
        ref: proposalJson.ref || "",
        rev: proposalJson.rev || "1",
        client_name: proposalJson.client?.name || "",
        project_title: proposalJson.project?.title || "",
        data: proposalJson,
        updated_at: new Date().toISOString(),
      },
      "slug"
    );
  }
}
