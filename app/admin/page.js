import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth";
import AdminConsole from "@/components/AdminConsole";

export const dynamic = "force-dynamic";

export default function AdminPage() {
  const session = getCurrentSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/panel");
  return <AdminConsole currentUser={session} />;
}
