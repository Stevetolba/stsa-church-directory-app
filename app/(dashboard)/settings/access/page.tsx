import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { UserAccessManager } from "@/components/UserAccessManager";

// ADR-0039: admin-only. requireAdmin() on /api/admin/access is the real guard;
// this redirect avoids landing on a page that would only 403.
export default async function UserAccessSettingsPage() {
  const session = await auth();
  if (session?.user?.role !== "admin") redirect("/");

  return <UserAccessManager />;
}
