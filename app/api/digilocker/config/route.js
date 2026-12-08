import { DIGILOCKER_DOCS, getDigiLockerConfig, isRealDigiLockerConfigured } from "@/lib/digilocker";

export const runtime = "nodejs";

export async function GET() {
  const cfg = getDigiLockerConfig();
  return Response.json({
    ...cfg,
    availableDocs: DIGILOCKER_DOCS,
    mode: isRealDigiLockerConfigured() ? "live" : "sandbox",
  });
}
