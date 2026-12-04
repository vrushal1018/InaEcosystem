import { getCurrentSession } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  const session = getCurrentSession();
  if (!session) return Response.json({ authenticated: false }, { status: 401 });
  return Response.json({
    authenticated: true,
    user: {
      uniqueId: session.uniqueId,
      name: session.name,
      email: session.email,
      mobile: session.mobile,
      role: session.role,
      tokenId: session.tokenId,
      expiresAt: session.expiresAt,
    },
  });
}
