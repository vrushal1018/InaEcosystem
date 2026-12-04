import fs from "fs";
import os from "os";
import path from "path";

let _canWriteLocal = null;

export function canWriteLocal() {
  if (_canWriteLocal !== null) return _canWriteLocal;
  if (process.env.VERCEL) {
    _canWriteLocal = false;
    return false;
  }
  try {
    const testDir = path.join(process.cwd(), "data");
    fs.mkdirSync(testDir, { recursive: true });
    fs.accessSync(testDir, fs.constants.W_OK);
    _canWriteLocal = true;
  } catch {
    _canWriteLocal = false;
  }
  return _canWriteLocal;
}

export function getWritableDataDir(...parts) {
  const dir = canWriteLocal()
    ? path.join(process.cwd(), "data", ...parts)
    : path.join(os.tmpdir(), "isw-data", ...parts);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getWritablePublicUploadDir(slug) {
  if (canWriteLocal()) {
    const dir = path.join(process.cwd(), "public", "uploads", slug);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return { dir, urlPrefix: `/uploads/${slug}` };
  }
  const dir = path.join(os.tmpdir(), "isw-data", "public-uploads", slug);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return { dir, urlPrefix: `/api/uploads/${slug}` };
}
