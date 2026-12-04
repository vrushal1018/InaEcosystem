import fs from "fs";
import path from "path";

const DIR = path.join(process.cwd(), "data", "proposals");

export function listProposals() {
  return fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
}

export function getProposal(slug) {
  const file = path.join(DIR, slug + ".json");
  if (!/^[a-z0-9-]+$/.test(slug) || !fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
