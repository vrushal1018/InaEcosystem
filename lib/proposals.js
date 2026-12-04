import fs from "fs";
import os from "os";
import path from "path";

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
