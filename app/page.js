import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default function Home() {
  const session = getCurrentSession();
  if (session) redirect("/panel");
  redirect("/login");
}
